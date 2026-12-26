import unittest
from cycles_device import choose_device, gpu_runtime_error, render_error_text
class DevicePolicy(unittest.TestCase):
    def test_default_prefers_optix(self):
        probed=[]
        def avail(b):
            probed.append(b)
            return ['test GPU']
        x=choose_device('auto','win32',avail)
        self.assertEqual((x['backend'],x['fallback'],probed),('OPTIX',None,['OPTIX']))
    def test_alternate_backends(self):
        for kind in ('CUDA','HIP','ONEAPI'):
            with self.subTest(kind=kind):
                def detect(b):
                    if b=='OPTIX':raise TypeError('not in this build')
                    return ['GPU'] if kind==b else []
                self.assertEqual(choose_device('gpu','linux',detect)['backend'],kind)
    def test_cpu_no_discovery(self):
        self.assertEqual(choose_device('cpu','win32',lambda _:self.fail())['backend'],'CPU')
    def test_auto_visible_fallback_gpu_errors(self):
        x=choose_device('auto','linux',lambda _:[])
        self.assertEqual((x['backend'],x['fallback']),('CPU','no-compatible-gpu'))
        with self.assertRaisesRegex(RuntimeError,'CPU was not started'):choose_device('gpu','win32',lambda _:[])
    def test_mac_even_if_previous_cpu_or_gpu_choice(self):
        for pref in ('auto','cpu','gpu'):
            for metal in (True,False):
                def detect(b):
                    self.assertEqual(b,'METAL')
                    return ['Mac GPU'] if metal else []
                x=choose_device(pref,'darwin',detect)
                self.assertEqual(x['policy'],'auto')
                self.assertEqual(x['backend'],'METAL' if metal else 'CPU')
    def test_bad_policy(self):
        with self.assertRaises(ValueError):choose_device('device0','linux',lambda _:[])
    def test_auto_fallback_classifier(self):
        self.assertTrue(gpu_runtime_error('CUDA error: out of memory'))
        self.assertFalse(gpu_runtime_error('Incorrect color view transform'))
    def test_render_errors_are_plain_sentences(self):
        for text in ('CUDA error: out of memory','System is out of GPU and shared host memory'):
            self.assertIn('not enough memory',render_error_text(RuntimeError(text),'GPU'))
        self.assertEqual(render_error_text(RuntimeError('Error: kernel 0x3f'),'GPU'),'Cycles could not finish the render (GPU). Try again.')
if __name__=='__main__':unittest.main()
