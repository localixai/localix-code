//! The forms of a step that are computed here. The format has more of some than any net of the voice takes, and one computed as if
//! it were another gives numbers that are wrong without a word: it is refused as the net is read.

use std::collections::HashMap;

use crate::fault::Unspoken;
use crate::onnx::{Step, Told};
use crate::tensor::Tensor;

/// Whether each of `steps` is in a form that is computed.
///
/// # Errors
/// Which is not.
pub(super) fn known(steps: &[Step], taught: &HashMap<String, Tensor>) -> Result<(), Unspoken> {
    for step in steps {
        let whole = |name: &str, else_: i64| match step.told.get(name) {
            Some(Told::Whole(is)) => *is,
            _ => else_,
        };
        let is = match step.does.as_str() {
            // One slope for every number, and a taught one.
            "PRelu" => {
                let slope = step.takes.get(1).and_then(|name| taught.get(name));
                slope.is_some_and(|slope| slope.data.len() == 1)
            }
            // Along the last side alone: one counted from the first is held against it as it is computed.
            "Softmax" | "LayerNormalization" => whole("axis", -1) >= -1,
            // The sides that were summed are gone after.
            "ReduceSum" => whole("keepdims", 1) == 0,
            // A side of nought is the one there was.
            "Reshape" => whole("allowzero", 0) == 0,
            _ => true,
        };
        if !is {
            return Err(Unspoken::from("in a form that is not known").of(&step.does));
        }
    }
    Ok(())
}
