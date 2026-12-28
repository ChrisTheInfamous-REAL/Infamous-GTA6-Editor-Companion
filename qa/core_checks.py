#!/usr/bin/env python3
"""Money, garage, outfit, teleport and version checks on a real save fixture."""
import json,re,sys,unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'src'/'infamous'/'engine'))
import featurelib as fl
import garage,money,outfits,savedit,tabextras

FIXTURES=sorted((ROOT.parent/'attached_assets').glob('SARC0000*'))


@unittest.skipUnless(FIXTURES,'No SARC0000 save fixture available')
class CoreEditTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.save=FIXTURES[-1].read_bytes()

    def test_money_changes_only_the_chosen_balance(self):
        rows=money.scan(self.save)['items']
        cash=next(r for r in rows if r['kind']=='cash')
        new=1234 if cash['value']!=1234 else 4321
        out,_=money.patch(self.save,[{'inv':cash['inv'],'idx':cash['idx'],'value':cash['value'],'newValue':new}])
        after={(r['inv'],r['idx']):r['value'] for r in money.scan(out)['items']}
        for r in rows:
            self.assertEqual(after[r['inv'],r['idx']],new if r is cash else r['value'])

    def test_garage_plate_change_reads_back(self):
        cars=garage.read(self.save)['vehicles']
        car=next((c for c in cars if c.get('plateEdit') and c.get('plate')),None)
        if car is None:self.skipTest('No car with an editable plate')
        out,_=garage.apply(self.save,{'plates':[{'key':car['key'],'from':car['plate'],'to':'QATEST12'}]})
        after=garage.read(out)['vehicles']
        self.assertEqual(len(after),len(cars))
        self.assertEqual(next(c for c in after if c['key']==car['key'])['plate'],'QATEST12')

    def test_monster_stance_reads_back_and_survives_one_edit(self):
        car=next((c for c in garage.read(self.save)['vehicles'] if c.get('stanceEdit')),None)
        if car is None:self.skipTest('No car with an editable stance')
        big={'wheel_size_all':15,'wheel_size_front':30,'wheel_size_rear':10,
             'suspension_all':-25,'suspension_front':30,'suspension_rear':30}
        def edit(data,pairs):
            out,_=garage.apply(data,{'experimental':True,'stance':[{'key':car['key'],'set':pairs}]})
            return out,next(c for c in garage.read(out)['vehicles'] if c['key']==car['key'])['stance']
        out,after=edit(self.save,big)
        self.assertEqual({k:after[k] for k in big},big)
        _,again=edit(out,{'spacing_all':3})
        self.assertEqual(again,dict(after,spacing_all=3))
        # Mod Lab / monster offset, width and camber: read back, then replaced rather than stacked
        wide={f'{fam}_{ax}':v for fam,v in (('spacing',30),('width',15),('camber',-15)) for ax in ('all','front','rear')}
        out,after=edit(out,wide)
        self.assertEqual({k:after[k] for k in wide},wide)
        out,replaced=edit(out,{k:2 for k in wide})
        self.assertEqual(replaced,dict(after,**{k:2 for k in wide}))
        _,stock=edit(out,{k:0 for k in wide})
        self.assertEqual(stock,dict(after,**{k:0 for k in wide}))

    def test_clearing_an_outfit_slot_reads_back(self):
        def slots(data):
            lucia=next(c for c in outfits.read(data)['characters'] if c['key']=='lucia')
            return {s['slot']:s for s in lucia['outfitSlots']}
        before=slots(self.save)
        slot=next((k for k,s in before.items() if not s['empty'] and not s['worn'] and s['listed']),None)
        if slot is None:self.skipTest('No saved outfit that is not being worn')
        out,_=outfits.apply(self.save,{'lucia':{'clear':[slot]}})
        after=slots(out)
        self.assertTrue(after[slot]['empty'])
        for k in before:
            if k!=slot:self.assertEqual(after[k]['empty'],before[k]['empty'])

    def test_teleport_to_a_known_destination(self):
        for row in tabextras.search_teleports('Mod Shop')['items']:
            try:
                out,info=tabextras.apply_teleport(self.save,row['x'],row['y'],row['z'])
            except tabextras.TabExtrasError:
                continue
            self.assertNotEqual(out,self.save)
            fl.Save(out)
            return
        self.fail('No Mod Shop destination could be applied')

    def test_exploration_pack_buttons_change_the_save(self):
        for part,choice in (('standoutDiscovery',{'flag':3}),('fishingLog',True),('activitiesComplete',{'fillTimes':False}),
                            ('stuntsPack',{'groups':'all','challenges':True,'basePar':True,'fillRecords':False})):
            with self.subTest(part):
                out,log=savedit.apply(self.save,{'completion':{part:choice}})
                if not log:continue                       # this save already has it
                self.assertNotEqual(out,self.save)
                self.assertEqual(savedit.apply(out,{'completion':{part:choice}})[1],[])

    def test_pack_picks_survive_the_save_request(self):
        import app                       # the page compares what it sent with what the server kept as saved
        sent={'exploreUnlock':True,'standoutDiscovery':{'flag':3},'stuntsPack':{'groups':'all'},
              'wainkScans':{'ids':'all'},'activitiesComplete':{'fillTimes':False},'fishingLog':True}
        self.assertEqual(app.patch_edits({'completion':sent})['completion'],sent)

    def test_weapon_workshop_reads_a_save_over_the_old_4095_limit(self):
        import items,weapongiver
        big,_=items.apply(self.save,items.clothing_choice())
        self.assertGreater(max(len(items._column(i[items.money.K_ITEMS])) for i in items.guns._inventories(fl.Save(big).text(items.SEC))[1]),4095)
        self.assertTrue(weapongiver.read(big)['ok'])

    def test_a_strength_stat_edit_also_moves_the_physique(self):
        import money,physique
        ents,secs,*_=money._load(self.save)
        row=fl.Stats(secs[money._sec(ents,money.SEC_STAT)]).row('currentlevel','muscle',physique.OWNERS['Lucia'])
        edit={k:row[k] for k in ('group','row','base','qual','owner','value')}
        edit['newValue']=2 if row['value']!=2 else 1
        log=savedit.apply(self.save,{'stats':[edit]})[1]
        self.assertGreater(len(log),1,'only the stat row changed: the physique was not synced')

    def test_leonida_64_bit_model_codes_name_the_car(self):
        import vehicleshare,garage
        self.assertTrue(all(int(m,16) in garage.MODELS for m in vehicleshare.KNOWN64.values()))
        hit=vehicleshare.resolve_xml_model_info('0x10B562DEC1E138AA',[])
        self.assertEqual((hit['model'],hit['method']),('fe6d9e0b','code'))
        learned={'10b562dec1e138aa':'2189d250'}                 # the player's own pick comes first
        self.assertEqual(vehicleshare.resolve_xml_model_info('0x10B562DEC1E138AA',[],learned)['model'],'2189d250')

    def test_teleport_rejects_off_map_coordinates(self):
        with self.assertRaises(tabextras.TabExtrasError):
            tabextras.apply_teleport(self.save,999999,0,0)


class VersionTests(unittest.TestCase):
    def test_every_place_shows_the_same_version(self):
        src=ROOT/'src'
        version=json.loads((src/'app'/'package.json').read_text())['version']
        engine=(src/'infamous'/'engine'/'app.py').read_text()
        self.assertEqual(re.search(r"^VERSION = '([^']+)'",engine,re.M)[1],version)
        # The sidebar and About box ask the app for its version; a number typed in there would go stale.
        screen=(src/'app'/'electron'/'infamous'/'app.js').read_text()
        self.assertIn('window.saveTransfer.version()',screen)
        self.assertNotRegex(screen,r'\bv?\d+\.\d+\.\d+\b')
        self.assertIn(f'## v{version} ',(ROOT/'CHANGELOG.md').read_text())
        self.assertIn(f'"ProductVersion" "{version}"',(ROOT/'setup.nsi').read_text())


if __name__=='__main__':
    unittest.main()
