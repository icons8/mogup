"""Cycles render-device policy. No persistent Blender preferences are saved."""
import re
BACKENDS=('OPTIX','CUDA','HIP','ONEAPI')

def choose_device(request, platform, discover):
    if request not in ('auto','gpu','cpu'):
        raise ValueError('Unknown Cycles device mode.')
    policy='auto' if platform=='darwin' else request
    if policy!='cpu':
        for kind in (('METAL',) if platform=='darwin' else BACKENDS):
            try:
                names=discover(kind)
            except (TypeError, RuntimeError, ValueError):
                continue
            if names:
                return dict(policy=policy, backend=kind, names=list(names), fallback=None)
        if policy=='gpu':
            raise RuntimeError('Cycles found no compatible GPU. The CPU was not started. Choose “Auto” or “CPU” in the render settings.')
    return dict(policy=policy,backend='CPU',names=[],fallback='no-compatible-gpu' if policy=='auto' else None)

def device_label(info):
    text=info['backend'] + (' · '+', '.join(info['names']) if info['names'] else '')
    if info['fallback']=='no-compatible-gpu': return 'Auto → '+text+' (no GPU found)'
    if info['fallback']=='gpu-render-error': return 'Auto → '+text+' (GPU error)'
    return text

def gpu_runtime_error(text):
    msg=str(text).lower()
    return any(key in msg for key in ('out of memory','device lost','device removed','cuda error','optix error','hip error','oneapi error','metal error','device kernel'))

def render_error_text(exc, device):
    if re.search('out of .*memory',str(exc),re.I):
        return 'There was not enough memory for this render ('+device+'). Use a smaller frame or fewer objects.'
    return 'Cycles could not finish the render ('+device+'). Try again.'
