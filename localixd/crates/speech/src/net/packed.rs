//! Weights that are kept in a few bits each, made whole as a net is read: the file says them as whole numbers and the size of
//! one step for so many of them, and the steps that multiply the two. What depends on nothing else is worked out once, here.

use std::collections::HashMap;
use std::sync::Arc;

use memmap2::MmapMut;

use crate::fault::Unspoken;
use crate::onnx::{Packed, Step, Told};
use crate::tensor::{Data, Reals, Tensor};

/// Works out every step at the start of a net that only makes its weights, into `taught`.
pub(super) fn unpacked(
    steps: Vec<Step>,
    taught: &mut HashMap<String, Tensor>,
    mut packed: HashMap<String, Packed>,
) -> Result<Vec<Step>, Unspoken> {
    let mut kept = Vec::with_capacity(steps.len());
    // All of them in one piece of the system's own memory, which it has back the moment they are let go; what is asked of the
    // allocator it may keep for later, hundreds of megabytes of a program that is silent.
    let many: usize = packed.values().map(|few| few.all.len()).sum();
    let none = |why: std::io::Error| Unspoken::read(format!("no memory for the weights: {why}"));
    let mut all = MmapMut::map_anon(many.max(1) * size_of::<f32>()).map_err(none)?;
    let mut end = 0;
    let mut parts = Vec::new();
    for step in &steps {
        let name = |at: usize| step.takes.get(at).map_or("", String::as_str);
        if step.does == "DequantizeLinear" {
            // Taken out of the packed ones: they are needed no more.
            let few = packed.remove(name(0)).zip(by(&steps, taught, name(1)));
            let (few, by) = few.ok_or("packed weights without their steps")?;
            let part = end..end + few.all.len() * size_of::<f32>();
            end = part.end;
            let out = all
                .get_mut(part.clone())
                .and_then(|it| bytemuck::try_cast_slice_mut(it).ok());
            whole(step, &few, by, out.unwrap_or_default())?;
            parts.push((step.gives.first().cloned(), few.dims, part));
        }
    }
    let all = Arc::new(all.make_read_only().map_err(none)?);
    for (name, dims, part) in parts {
        let data = Data::Real(Reals::Part(Arc::clone(&all), part));
        taught.extend(name.map(|name| (name, Tensor { dims, data })));
    }
    for step in steps {
        let [first, rest @ ..] = &step.takes[..] else {
            kept.push(step);
            continue;
        };
        let known = step.takes.iter().all(|name| taught.contains_key(name));
        let made = match step.does.as_str() {
            "DequantizeLinear" => continue,
            // Real numbers stay real ones, whatever number of bits they were kept in.
            "Cast" if known && taught[first].reals().is_ok() => taught[first].clone(),
            "Reshape" if known && taught.get(first).is_some_and(|is| is.reals().is_ok()) => {
                let to = rest.first().map(|name| taught[name].wholes()).transpose()?;
                super::steps::reshaped(&taught[first], to.unwrap_or_default())?
            }
            _ => {
                kept.push(step);
                continue;
            }
        };
        if let Some(name) = step.gives.first() {
            taught.insert(name.clone(), made);
        }
    }
    Ok(kept)
}

/// The steps a table was packed by, which may be kept in fewer bits themselves and only named anew by the step before.
fn by<'a>(steps: &[Step], taught: &'a HashMap<String, Tensor>, name: &str) -> Option<&'a Tensor> {
    let cast = |step: &&Step| step.does == "Cast" && step.gives.iter().any(|gives| gives == name);
    let first = || steps.iter().find(cast)?.takes.first();
    taught.get(name).or_else(|| taught.get(first()?))
}

/// Rows of whole numbers into `out`, each by the step of its row, or of its few in the row.
fn whole(step: &Step, packed: &Packed, by: &Tensor, out: &mut [f32]) -> Result<(), Unspoken> {
    let [rows, long] = packed.dims[..] else {
        return Err("packed weights are rows".into());
    };
    let few = match step.told.get("block_size") {
        Some(Told::Whole(few)) if *few > 0 => usize::try_from(*few).unwrap_or(long),
        _ => long,
    };
    let by = by.reals()?;
    if long == 0 || by.len() != rows * long.div_ceil(few) {
        return Err("packed weights without their steps".into());
    }
    let steps = by.chunks_exact(long.div_ceil(few));
    let rows = packed
        .all
        .chunks_exact(long)
        .zip(out.chunks_exact_mut(long));
    for ((row, out), by) in rows.zip(steps) {
        for ((row, out), by) in row.chunks(few).zip(out.chunks_mut(few)).zip(by) {
            for (to, &one) in out.iter_mut().zip(row) {
                *to = f32::from(one) * by;
            }
        }
    }
    Ok(())
}
