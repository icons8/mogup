import ast, unittest
from pathlib import Path
SOURCE=Path(__file__).with_name('cycles.py').read_text('utf-8')

def overlit(m,key=1.91,fill=.565,laptop=False,covered=False,plain=True,**scene):
    """overlit() of cycles.py itself, in the light of the first scene of a laptop."""
    code=ast.Module([n for n in ast.parse(SOURCE).body if getattr(n,'name',None)=='overlit'],[])
    scope={'s':{'floorBelow':True,'rig':{'key':key,'fill':fill},**scene}}
    exec(compile(code,'cycles.py','exec'),scope)
    return scope['overlit']({'rough':.48,'metal':0,**m},laptop,covered,plain)

SCREEN,CLOTH,SATIN,DECK={'screen':True,'coat':.35},{'cloth':True,'rough':.84},{'rough':.34},{'metal':.85,'rough':.34}
class Light(unittest.TestCase):
    def test_the_lamp_is_taken_back(self):
        # Measured against the editor: a screen came out 1.14 to 1.22 times brighter, a cap and an envelope about 1.4.
        self.assertAlmostEqual(overlit(SCREEN),.83,delta=.02)
        self.assertAlmostEqual(overlit(DECK,laptop=True),.88,delta=.02)
        for m in (CLOTH,SATIN): self.assertAlmostEqual(overlit(m),.74,delta=.02)
    def test_the_map_alone_changes_nothing(self):
        for m in (SCREEN,CLOTH,SATIN): self.assertEqual(overlit(m,key=0),1)
        self.assertEqual(overlit(DECK,key=0,laptop=True),1)
        steps=[overlit(CLOTH,key=k/10) for k in range(20)]
        self.assertEqual(steps,sorted(steps,reverse=True))
        self.assertLess(max(a-b for a,b in zip(steps,steps[1:])),.1)
    def test_a_card_in_a_clear_holder(self):
        # A badge came out lighter than in the editor. The same card without a holder keeps its number.
        self.assertAlmostEqual(overlit({'rough':.88},covered=True),.79,delta=.03)
        self.assertEqual(overlit({'rough':.88}),1)
        self.assertEqual(overlit({'rough':.88},key=0,covered=True),1)
    def test_paper_under_a_strong_lamp(self):
        # The cream notebook of a set came out almost white, 251 against 236 in the editor.
        paper={'rough':.88}
        self.assertAlmostEqual(overlit(paper,key=1.87,fill=.77,evenPaper=True),.93,delta=.02)
        self.assertEqual(overlit(paper,key=0,evenPaper=True),1)
        self.assertEqual(overlit(paper,key=1.87,fill=.77),1) # a saved project
    def test_a_varnished_bottle_with_a_metal_cap(self):
        # In the light of the blue bottle its cap came out 237 against 160 in the editor, and the varnish paled the blue.
        cap,skin={'metal':.84,'rough':.3},{'coat':.23,'metal':.05,'rough':.42}
        self.assertAlmostEqual(overlit(cap,key=2.27,fill=1.43),.57,delta=.02)
        self.assertAlmostEqual(overlit(skin,key=2.27,fill=1.43),.77,delta=.02)
        for m in (cap,skin):
            self.assertEqual(overlit(m,key=.19,fill=.89),1) # the lamp of a can only throws the shadow
            self.assertEqual(overlit(m,key=2.27,fill=1.43,plain=False),1) # the frame of a phone, the card of a badge
            steps=[overlit(m,key=k/20,fill=1.43) for k in range(60)]
            self.assertEqual(steps,sorted(steps,reverse=True))
            self.assertLess(max(a-b for a,b in zip(steps,steps[1:])),.05)
    def test_a_satin_mug_is_not_a_metal_cap(self):
        satin={'metal':14/100,'rough':.42}
        paint={'metal':0,'rough':.42}
        self.assertEqual(overlit(satin,key=2.27,fill=1.43),overlit(paint,key=2.27,fill=1.43)) # as paint of the same roughness
        self.assertEqual(overlit({**satin,'film':1},key=2.27,fill=1.43),overlit(paint,key=2.27,fill=1.43))
        self.assertEqual(overlit(satin,key=0),1)
        self.assertLess(overlit({**satin,'metal':.96},key=2.27,fill=1.43),.6)
        self.assertLess(overlit({**satin,'metal':.1},key=2.27,fill=1.43),.6) # a painted frame keeps its factor
    def test_what_has_a_factor_of_its_own_stays(self):
        for m in ({'rough':.9},{'coat':.5},{'polymer':{'scatter':1}},{'glass':True},{'decal':True},{'film':1},{'holo':[1]},{'tube':True}):
            self.assertEqual(overlit(m),1,m)
    def test_old_projects_and_signs_stay(self):
        for m in (SCREEN,CLOTH,SATIN): self.assertEqual(overlit(m,floorBelow=False),1)
        self.assertEqual(overlit(SATIN,signs=True),1)

if __name__=='__main__': unittest.main()
