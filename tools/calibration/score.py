import numpy as np
def iou(a, b):
    u = np.logical_or(a, b).sum()
    return float(np.logical_and(a, b).sum() / u) if u else 0.0
def sorensen(a, b):
    s = a.sum() + b.sum()
    return float(2 * np.logical_and(a, b).sum() / s) if s else 0.0
def size_class(ha):
    return 'small <50 ha' if ha < 50 else ('medium 50-500 ha' if ha < 500 else 'large >=500 ha')
