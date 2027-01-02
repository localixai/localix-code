"""Writes `steps.onnx`, a small net with every step the voice's nets are made of, and `steps.truth`, what ONNX Runtime makes of
it (32-bit, the low byte first). Run by hand when a step is added: python steps.py (onnx 1.22, onnxruntime 1.23.1, numpy)."""
import pathlib
import numpy as np, onnx, onnxruntime as ort
from onnx import TensorProto as T, helper as h, numpy_helper as n

here = pathlib.Path(__file__).parent
rng = np.random.default_rng(7)
nodes, taught, parts = [], [], []

def give(value, kind='f4'):
    name = f'k{len(taught)}'
    taught.append(n.from_array(np.asarray(value, dtype=kind), name))
    return name

def said(value, kind='i8'):
    name = f'c{len(nodes)}'
    nodes.append(h.make_node('Constant', [], [name], value=n.from_array(np.asarray(value, dtype=kind))))
    return name

def step(does, takes, count=1, **told):
    gives = [f'n{len(nodes)}_{at}' for at in range(count)]
    nodes.append(h.make_node(does, takes, gives, **told))
    for name in gives:
        real, flat = f'{name}_real', f'{name}_flat'
        nodes.append(h.make_node('Cast', [name], [real], to=T.FLOAT))
        nodes.append(h.make_node('Reshape', [real, line], [flat]))
        parts.append(flat)
    return gives[0] if count == 1 else gives

line = said([-1])
some = lambda *dims: rng.normal(size=dims)
x, y, ids = 'sound', 'other', 'signs'
for does in ('Add', 'Sub', 'Mul', 'Div'):
    step(does, [x, y]); step(does, [x, give(some(4, 1))]); step(does, [x, give(some())]); step(does, [ids, said([3])])
step('Pow', [x, give(2)]); step('Pow', [said([3, 4]), give(2)])
for does in ('Erf', 'Exp', 'Relu', 'Tanh', 'Sin', 'Cos', 'Softplus', 'Reciprocal'): step(does, [x])
step('Erf', [give(np.linspace(-5, 5, 301))]); step('Exp', [give(np.linspace(-20, 5, 101))])
step('Clip', [x, give(-.5), give(.5)]); step('Clip', [ids, said(1), said(3)]); step('Clip', [x, give(0)])
step('PRelu', [x, give([[.25]])]); step('Softmax', [x], axis=-1)
is_ = step('Equal', [ids, said([[2]])]); step('Where', [is_, give(some(2, 3)), give(-1)]); step('Where', [is_, ids, said([[0]])])
step('Cast', [x], to=T.INT64); step('Cast', [ids], to=T.BOOL)
step('Concat', [x, y], axis=1); step('Concat', [x, y], axis=-1); step('Concat', [ids, ids], axis=0)
step('ConstantOfShape', [said([2, 3])], value=n.from_array(np.array([5], 'i8'))); step('ConstantOfShape', [said([2])], value=n.from_array(np.array([.5], 'f4')))
step('Expand', [give(some(2, 1, 1)), said([1, 4, 3])]); step('Tile', [x, said([2, 1, 3])])
step('Gather', [x, said(1)], axis=2); step('Gather', [give(some(6, 3)), ids]); step('Gather', [x, said([-1, 0])], axis=1)
step('Pad', [x, said([0, 0, 2, 0, 0, 3])], mode='edge'); step('Pad', [x, said([0, 1, 0, 0, 0, 2]), give(.5)], mode='constant'); step('Pad', [ids, said([0, 1, 0, 0])], mode='constant')
step('ReduceSum', [x, said([1])], keepdims=0); step('ReduceSum', [x, said([1, 2])], keepdims=0)
step('Reshape', [x, said([0, 2, -1])]); step('Shape', [x])
step('Slice', [x, said([1]), said([4]), said([2])]); step('Slice', [x, said([-1]), said([-9]), said([2]), said([-1])]); step('Slice', [x, said([0, 1]), said([9, 5]), said([1, 2]), said([1, 2])])
step('Split', [x, said([1, 3])], 2, axis=1); step('Split', [x], 3, axis=2, num_outputs=3)
step('Unsqueeze', [x, said([0, 3])]); step('Squeeze', [give(some(1, 3, 1)), said([0])]); step('Squeeze', [give(some(1, 3, 1))])
step('Transpose', [x], perm=[0, 2, 1]); step('Transpose', [give(some(2, 3, 4, 2))], perm=[1, 0, 3, 2])
step('MatMul', [step('Transpose', [x], perm=[0, 2, 1]), y]); step('MatMul', [x, give(some(6, 5))]); step('MatMul', [give(some(2, 3, 4, 5)), give(some(2, 1, 5, 6))])
step('MatMul', [give(some(100, 70)), give(some(70, 90))])
step('Gemm', [give(some(2, 5)), give(some(3, 5)), give(some(3))], transB=1)
step('LayerNormalization', [x, give(some(6)), give(some(6))], axis=-1, epsilon=1e-6)
step('BatchNormalization', [x, give(some(4)), give(some(4)), give(some(4)), give(rng.uniform(.5, 2, 4))], epsilon=1e-5)
long = give(some(2, 4, 40))
step('Conv', [long, give(some(3, 4, 1)), give(some(3))], kernel_shape=[1]); step('Conv', [long, give(some(5, 4, 3))], kernel_shape=[3])
step('Conv', [long, give(some(4, 1, 5)), give(some(4))], kernel_shape=[5], group=4, dilations=[4])
step('Conv', [long, give(some(5, 4, 3)), give(some(5))], kernel_shape=[3], dilations=[2])
# The block the nets repeat, as their file has it: `src/net/fuse.rs` says it as one step.
for name, does, takes, told in [
    ('turned', 'Transpose', [give(some(2, 40, 4))], {'perm': [0, 2, 1]}),
    ('wide', 'Conv', ['turned', give(some(16, 4, 1)), give(some(16))], {'kernel_shape': [1]}),
    ('less', 'Div', ['wide', said(2 ** .5, 'f4')], {}), ('share', 'Erf', ['less'], {}), ('more', 'Add', ['share', said(1, 'f4')], {}),
    ('twice', 'Mul', ['wide', 'more'], {}), ('bent', 'Mul', ['twice', said(.5, 'f4')], {}),
]:
    nodes.append(h.make_node(does, takes, [name], **told))
step('Conv', ['bent', give(some(5, 16, 1)), give(some(5))], kernel_shape=[1])
# Weights in four bits by 32s and in eight by rows, as the voice's own files keep them: `src/net/packed.rs`.
for kind, top, by, told in ((T.INT4, 7, (3, 2), {'axis': 1, 'block_size': 32}), (T.INT8, 127, (3,), {'axis': 0})):
    name = f'few{kind}'
    few = np.append(rng.integers(-top, top + 1, 135), 0).astype('i1')
    raw = (few[::2] & 15 | (few[1::2] & 15) << 4).astype('u1') if kind == T.INT4 else few[:135]
    taught.append(h.make_tensor(name, kind, [3, 45], raw.tobytes(), raw=True))
    nodes.append(h.make_node('Cast', [give(rng.uniform(.01, .1, by), 'f2')], [name + 'by'], to=T.FLOAT))
    nodes.append(h.make_node('DequantizeLinear', [name, name + 'by'], [name + 'whole'], **told))
    nodes.append(h.make_node('Reshape', [name + 'whole', give([5, 9, 3], 'i8')], [name + 'laid']))
    step('Mul', [name + 'laid', give(2)])
nodes.append(h.make_node('Concat', parts, ['all'], axis=0))
graph = h.make_graph(nodes, 'steps', [h.make_tensor_value_info(x, T.FLOAT, [2, 4, 6]), h.make_tensor_value_info(y, T.FLOAT, [2, 4, 6]), h.make_tensor_value_info(ids, T.INT64, [2, 3])], [h.make_tensor_value_info('all', T.FLOAT, [None])], taught)
model = h.make_model(graph, opset_imports=[h.make_opsetid('', 21)], ir_version=10)
onnx.checker.check_model(model)
count = lambda first: (np.arange(48, dtype='f4').reshape(2, 4, 6) - first) / 8 + .01
out = ort.InferenceSession(model.SerializeToString()).run(None, {x: count(20), y: count(3), ids: np.array([[0, 1, 2], [3, 4, 5]])})[0]
(here / 'steps.onnx').write_bytes(model.SerializeToString()); (here / 'steps.truth').write_bytes(out.astype('<f4').tobytes())
print(len(nodes), 'steps', out.size, 'numbers', sorted({x.op_type for x in nodes}).__len__(), 'kinds')
