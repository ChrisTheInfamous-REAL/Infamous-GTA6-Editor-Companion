"""GTA VI vehicle Paint Type (real body paint finish) lookup tables for InfamousGTA6 Editor.

Each vehicle record holds three paint-layer type words (paint1_type, paint2_type, paint3_type).
Swapping those three words in place — while leaving the vehicle's body colour words untouched —
applies Chrome, Brushed Metal, Gloss, Smooth Gloss, Metallic, Satin, Matte, Glitter, Pearlescent,
Flip, or Colour Shift (Chameleon) directly on top of the car's existing body colour.
"""

LAYERS = (0xc22b0bd3, 0x1fd596cb, 0xdd9e4400)

FINISHES = {
    0x0201d444: {'name': None, 'word': 0x4ff444f6, 'parts': (0xa9edbe2a, 0x45e7f020, 0x65c39fea), 'film': 1.5, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.0, 'shift': True, 'shop': False},
    0x10222876: {'name': 'Fine Flake Glitter Flip', 'word': 0xbf6af134, 'parts': (0xc5b6704a, 0x9cb3ddf1, 0x68f821b8), 'film': 1.5, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.0349, 'shift': True, 'shop': True},
    0x105470e9: {'name': None, 'word': 0x299df84a, 'parts': (0x982b1aa5, 0x382f54af, 0x8dfcf05c), 'film': 1.25, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.0, 'shift': True, 'shop': False},
    0x19289399: {'name': None, 'word': 0xf044e66f, 'parts': (0x8ccd1107, 0x553d0aeb, 0x73000dd7), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': False},
    0x204510ce: {'name': None, 'word': 0x345d8dc9, 'parts': (0xc66b774d, 0x9b841b5b, 0x807d555d), 'film': 2.0, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.0, 'shift': True, 'shop': False},
    0x2a7f85b0: {'name': None, 'word': 0xa7da4592, 'parts': (0x8a9d3f38, 0x61920338, 0x9dbe557e), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': False},
    0x30bf7a04: {'name': None, 'word': 0xf1b03583, 'parts': (0xe2c5bf64, 0x4217c654, 0xdc6edc87), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': False},
    0x366f3d22: {'name': None, 'word': 0xfe322173, 'parts': (0xb303d07e, 0x17b213b5, 0x2a78a955), 'film': 1.75, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.0, 'shift': True, 'shop': False},
    0x36b36c2f: {'name': 'Matte Metallic', 'word': 0xe9e1b33a, 'parts': (0x3ec79964, 0x3afa0810, 0x19a3fa89), 'film': 0.0, 'ior': 1.0, 'flakes': True, 'flakeSize': 0.0, 'shift': False, 'shop': True},
    0x42d5b274: {'name': 'Pearlescent', 'word': 0xdf0ecbe5, 'parts': (0x84e6741c, 0x7ea0619c, 0x9ccc8e07), 'film': 0.2054, 'ior': 2.5957, 'flakes': True, 'flakeSize': 0.0, 'shift': True, 'shop': True},
    0x433647ed: {'name': 'Brushed Metal', 'word': 0x4810c070, 'parts': (0xcf8f7112, 0x8780f007, 0x442e22c6), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': True},
    0x44c6d9d1: {'name': None, 'word': 0xaadc7ac5, 'parts': (0xa0eeac54, 0xfee26216, 0x16b881d5), 'film': 2.5, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.0, 'shift': True, 'shop': False},
    0x4abe544f: {'name': 'Solid Satin', 'word': 0x09e4b122, 'parts': (0xe3f888f4, 0xcdc6cd1e, 0x2cc959a4), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': True},
    0x4b072ce3: {'name': None, 'word': 0xa2ab2df6, 'parts': (0xaf6f6b80, 0xba13f342, 0x70e70600), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': False},
    0x5af00623: {'name': None, 'word': 0x64a76e5c, 'parts': (0x8f3a08eb, 0xf123c699, 0x46e76232), 'film': 2.25, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.0, 'shift': True, 'shop': False},
    0x5f5955b0: {'name': 'Fine Flake Glitter', 'word': 0x883b9ea9, 'parts': (0x3a881d1f, 0x62f54ca1, 0xf7ead461), 'film': 0.0, 'ior': 1.0, 'flakes': True, 'flakeSize': 0.0349, 'shift': False, 'shop': True},
    0x66376b0e: {'name': None, 'word': 0x226b3a1a, 'parts': (0xbccc1690, 0x6bb68583, 0xb8c35e76), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': False},
    0x685a2213: {'name': None, 'word': 0xc18824d4, 'parts': (0xb8cd5889, 0x8b35fbdf, 0x2ea42e60), 'film': 2.75, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.0, 'shift': True, 'shop': False},
    0x6bf3ff46: {'name': 'Flip', 'word': 0x0a79a368, 'parts': (0xc66b774d, 0x9b841b5b, 0x807d555d), 'film': 2.0, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.0, 'shift': True, 'shop': True},
    0x76ea09df: {'name': None, 'word': 0x95d10d81, 'parts': (0xb60c469a, 0xfae21aef, 0x92029f55), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': False},
    0x7a1ae020: {'name': 'Medium Flake Glitter Flip', 'word': 0x8b847804, 'parts': (0xa108a523, 0xe9dbc3f6, 0xa899989a), 'film': 1.5, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.0694, 'shift': True, 'shop': True},
    0x82a82f4a: {'name': None, 'word': 0x53c4f44e, 'parts': (0x4c880290, 0x857a408e, 0x3f5eed29), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': False},
    0x84a73461: {'name': None, 'word': 0x0152a4ef, 'parts': (0xa08d75d3, 0x77ecbae7, 0xec0ee645), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': False},
    0x9429d3bd: {'name': 'Smooth Gloss', 'word': 0xd3dc25ea, 'parts': (0x4222a189, 0x6706bd26, 0x7a8f0a6e), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': True},
    0xa6efcf0a: {'name': 'Chrome', 'word': 0xd6911bc0, 'parts': (0xd7d4faba, 0xe82e4e98, 0x147395c8), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': True},
    0xab65883b: {'name': None, 'word': 0x0aff3f59, 'parts': (0xc925e032, 0xc2f7b9f7, 0xef776d46), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': False},
    0xaf7cbb2b: {'name': None, 'word': 0xc1dc97bc, 'parts': (0x05aad0d5, 0x3b101f78, 0xb6db33f3), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': False},
    0xb34c3e84: {'name': None, 'word': 0x8423e51b, 'parts': (0xeb2ec63c, 0x105bb800, 0x906efb10), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': False},
    0xc671e0d0: {'name': None, 'word': 0x7ad513e8, 'parts': (0x05cd2593, 0x13dc3a69, 0x7380de4b), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.01, 'shift': False, 'shop': False},
    0xd21501e3: {'name': 'Premium Metallic', 'word': 0x37a61856, 'parts': (0x602b7b9f, 0x48bfc8df, 0x3b5236a3), 'film': 0.0, 'ior': 1.0, 'flakes': True, 'flakeSize': 0.0, 'shift': False, 'shop': True},
    0xd5ca7221: {'name': 'Solid Metallic', 'word': 0xb4e88fd5, 'parts': (0x11682522, 0x642a68ca, 0xde2f9a81), 'film': 0.0, 'ior': 1.0, 'flakes': True, 'flakeSize': 0.0, 'shift': False, 'shop': True},
    0xd97f8340: {'name': None, 'word': 0xfd681fdf, 'parts': (0xab4440d7, 0xe25ba909, 0xc78ce387), 'film': 1.0, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.0, 'shift': True, 'shop': False},
    0xe2e3c639: {'name': 'Medium Flake Glitter', 'word': 0x31cf0d5c, 'parts': (0xdf06ff69, 0x646ce67c, 0x3fbb84ec), 'film': 0.0, 'ior': 1.0, 'flakes': True, 'flakeSize': 0.0694, 'shift': False, 'shop': True},
    0xefddaffc: {'name': None, 'word': 0xcad63abc, 'parts': (0x617aad45, 0x6335aac7, 0xb957471c), 'film': 0.75, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.0, 'shift': True, 'shop': False},
    0xf78ca205: {'name': 'Gloss', 'word': 0x7b31961f, 'parts': (0xfb76ceb1, 0x6fdfbf3f, 0xf33fd98e), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': True},
    0xf7ba48ed: {'name': 'Solid Matte', 'word': 0x8f369d73, 'parts': (0x630af3e6, 0xf36e3644, 0xfe2c6d59), 'film': 0.0, 'ior': 1.0, 'flakes': False, 'flakeSize': 0.0, 'shift': False, 'shop': True},
    0xf8c33f7d: {'name': 'Large Flake Glitter', 'word': 0xa0744ca5, 'parts': (0x5aa0677c, 0x80f7b8a4, 0x5af820c9), 'film': 0.0, 'ior': 1.0, 'flakes': True, 'flakeSize': 0.1041, 'shift': False, 'shop': True},
    0xf98f5243: {'name': 'Satin Metallic', 'word': 0xdad98e49, 'parts': (0xb9fdd85a, 0x9edc4db3, 0x14be0963), 'film': 0.0, 'ior': 1.0, 'flakes': True, 'flakeSize': 0.0, 'shift': False, 'shop': True},
    0xfb08c65a: {'name': None, 'word': 0x1d0d5f29, 'parts': (0x50a40b98, 0xb87b5551, 0xac852d78), 'film': 0.5, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.0, 'shift': True, 'shop': False},
    0xfee854b0: {'name': 'Large Flake Glitter Flip', 'word': 0x5b2415c6, 'parts': (0xcc01bc50, 0x833e9362, 0x15931dde), 'film': 1.5, 'ior': 2.2969, 'flakes': True, 'flakeSize': 0.1041, 'shift': True, 'shop': True},
}

# Map each individual paint-layer word -> (finish_item, layer_index 0..2).
# Note: 0x6bf3ff46 (Flip) and 0x204510ce share the same 3 layer words; prefer shop finish 0x6bf3ff46.
PART_ITEM = {}
PART_LAYER = {}
for _fid, _info in sorted(FINISHES.items(), key=lambda kv: (0 if kv[1]['shop'] else 1, kv[0])):
    for _idx, _pw in enumerate(_info['parts']):
        if _pw not in PART_ITEM:
            PART_ITEM[_pw] = _fid
        if _pw not in PART_LAYER:
            PART_LAYER[_pw] = _idx

OFFER = (
    0xa6efcf0a,   # Chrome
    0x433647ed,   # Brushed Metal
    0xf78ca205,   # Gloss
    0x9429d3bd,   # Smooth Gloss
    0xd21501e3,   # Premium Metallic
    0xd5ca7221,   # Solid Metallic
    0xf98f5243,   # Satin Metallic
    0x36b36c2f,   # Matte Metallic
    0xf7ba48ed,   # Solid Matte
    0x4abe544f,   # Solid Satin
    0x42d5b274,   # Pearlescent
    0x6bf3ff46,   # Flip (Chameleon)
    0x5f5955b0,   # Fine Flake Glitter
    0xe2e3c639,   # Medium Flake Glitter
    0xf8c33f7d,   # Large Flake Glitter
    0x10222876,   # Fine Flake Glitter Flip
    0x7a1ae020,   # Medium Flake Glitter Flip
    0xfee854b0,   # Large Flake Glitter Flip
    0xfb08c65a,   # Colour Shift 0.5
    0xefddaffc,   # Colour Shift 0.75
    0xd97f8340,   # Colour Shift 1.0
    0x105470e9,   # Colour Shift 1.25
    0x0201d444,   # Colour Shift 1.5
    0x366f3d22,   # Colour Shift 1.75
    0x5af00623,   # Colour Shift 2.25
    0x44c6d9d1,   # Colour Shift 2.5
    0x685a2213,   # Colour Shift 2.75
)

SEEN = {
    0x0201d444: ('Sunrise Emperor', "'97 Penumbra FF", "'85 Emperor", "'95 Impaler SZ"),
    0x105470e9: ("'90 Elegy", 'Penumbra'),
    0x366f3d22: ('Donk Boomazoom',),
    0x44c6d9d1: ("Vanessa's Growler", 'Growler'),
    0x5af00623: ('Banshee',),
    0xd97f8340: ('Purple Drank Emerus', 'Emerus'),
    0xfb08c65a: ('Tempesta', 'Cypher'),
}


def finish_label(fid):
    info = FINISHES.get(fid)
    if not info:
        return None
    if info['name']:
        return info['name']
    if info['shift']:
        return f"Colour Shift (Film {info['film']:g})"
    return f"Factory Finish 0x{fid:08x}"


# 191 GTA VI multi-layer vehicle paint colours (primary, secondary, pearlescent, paint4, premix + measured RGB swatches)
COLORS_191 = (
    {'name': 'Alpine White', 'family': 'Whites', 'rgb': '#787878', 'primary': '2c0a4902', 'secondary': 'ffb3caf8', 'pearl': '1c820c0e', 'paint4': '045996cd', 'premix': '06c2c88c'},
    {'name': 'Amber Orange', 'family': 'Oranges', 'rgb': '#895a22', 'primary': '43ca0fe7', 'secondary': '3c030f90', 'pearl': '75a27b4b', 'paint4': '14ad6b06', 'premix': '06c279fd'},
    {'name': 'Anthracite Grey', 'family': 'Greys', 'rgb': '#414141', 'primary': '5298eae0', 'secondary': 'e2efae02', 'pearl': '96a6407d', 'paint4': 'ba223ec9', 'premix': 'fac7f1ee'},
    {'name': 'Ash Grey', 'family': 'Greys', 'rgb': '#474747', 'primary': '2ff78dff', 'secondary': '2060036f', 'pearl': '852d4730', 'paint4': 'fc966e0e', 'premix': '7fa40f35'},
    {'name': 'Azure Blue', 'family': 'Blues', 'rgb': '#606060', 'primary': 'fbf9e592', 'secondary': 'abaed4be', 'pearl': 'cb35dcdf', 'paint4': None, 'premix': '47bd92a1'},
    {'name': 'Baby Blue', 'family': 'Blues', 'rgb': '#667792', 'primary': '4ffaa0c6', 'secondary': 'de5f4daf', 'pearl': '948e42fb', 'paint4': None, 'premix': 'ba2e30cd'},
    {'name': 'Baby Pink', 'family': 'Pinks', 'rgb': '#825f75', 'primary': 'a2045cd1', 'secondary': 'a0616f47', 'pearl': 'e6711a4d', 'paint4': '7e9929dc', 'premix': '0f33f214'},
    {'name': 'Beach Sand', 'family': 'Other', 'rgb': '#606060', 'primary': '64532a50', 'secondary': '7695bebe', 'pearl': '5bf6c23c', 'paint4': None, 'premix': 'e3000134'},
    {'name': 'Beechwood Brown', 'family': 'Other', 'rgb': '#38352e', 'primary': '753277bf', 'secondary': 'a545cea6', 'pearl': '72224fd9', 'paint4': '99436806', 'premix': 'f00a7bb5'},
    {'name': 'Biston Brown', 'family': 'Other', 'rgb': '#606060', 'primary': '3dc0157d', 'secondary': '6458d5bc', 'pearl': 'e032eb77', 'paint4': '5d01a01c', 'premix': '19513702'},
    {'name': 'Black', 'family': 'Blacks', 'rgb': '#2f2f2f', 'primary': 'cd483452', 'secondary': '7d72166d', 'pearl': '82b443e2', 'paint4': 'b6831b62', 'premix': '00f59f65'},
    {'name': 'Black Blue', 'family': 'Blues', 'rgb': '#1c222a', 'primary': 'de15d170', 'secondary': '483c3b03', 'pearl': '65ae9ff8', 'paint4': '1fc81d49', 'premix': '77c1f502'},
    {'name': 'Black Purple', 'family': 'Purples', 'rgb': '#2a2a2a', 'primary': 'ee0cef10', 'secondary': 'c2106162', 'pearl': 'f1e9828f', 'paint4': '3492aac4', 'premix': 'fdcbf908'},
    {'name': 'Black Red', 'family': 'Reds', 'rgb': '#321616', 'primary': 'f0c0647b', 'secondary': '16a70a81', 'pearl': '02838cd6', 'paint4': '6ff012bf', 'premix': '1cbeb3ec'},
    {'name': 'Black Steel', 'family': 'Blacks', 'rgb': '#313131', 'primary': '311c7357', 'secondary': 'b9b93e06', 'pearl': 'f2502da4', 'paint4': '47d8ce45', 'premix': 'b8d72184'},
    {'name': 'Blaze Red', 'family': 'Reds', 'rgb': '#70382e', 'primary': '19530607', 'secondary': '759df9a8', 'pearl': '40572608', 'paint4': None, 'premix': '6400337f'},
    {'name': 'Blue', 'family': 'Blues', 'rgb': '#323855', 'primary': '0a5cb938', 'secondary': '8d44cc25', 'pearl': '7b7c44a6', 'paint4': '2e31c816', 'premix': '419c86b3'},
    {'name': 'Blue Silver', 'family': 'Silvers', 'rgb': '#606060', 'primary': 'f67dc2a7', 'secondary': 'd13108fd', 'pearl': '5aa3e82d', 'paint4': '76c5aebe', 'premix': '6d95a302'},
    {'name': 'Blush Pink Red', 'family': 'Reds', 'rgb': '#606060', 'primary': '874f99d7', 'secondary': '95730e74', 'pearl': '2abd102e', 'paint4': None, 'premix': 'c117795c'},
    {'name': 'Bold Blue', 'family': 'Blues', 'rgb': '#606060', 'primary': '06c50dff', 'secondary': 'a69542ff', 'pearl': '6e2433c5', 'paint4': '66e5a947', 'premix': 'a33c85fb'},
    {'name': 'Breakfast Blue', 'family': 'Blues', 'rgb': '#386260', 'primary': 'caca54a9', 'secondary': '1ba21fee', 'pearl': '0bd148b8', 'paint4': '017d971a', 'premix': '9b2cc0b9'},
    {'name': 'Bright Blue', 'family': 'Blues', 'rgb': '#454b7a', 'primary': 'cbd40d20', 'secondary': '4ed6628b', 'pearl': '4330fcaa', 'paint4': '00c531c2', 'premix': '2326d235'},
    {'name': 'Bright Breakfast Blue', 'family': 'Blues', 'rgb': '#606060', 'primary': '4e0d5ad0', 'secondary': 'addd72a2', 'pearl': 'd2e13cfa', 'paint4': None, 'premix': '20146a04'},
    {'name': 'Bright Green', 'family': 'Greens', 'rgb': '#56913b', 'primary': 'c80f0ffe', 'secondary': '0e47b955', 'pearl': '54cf3e8d', 'paint4': '14f6f50c', 'premix': '679d319f'},
    {'name': 'Bright Orange', 'family': 'Oranges', 'rgb': '#aa6038', 'primary': 'fdce9849', 'secondary': 'ae2f2dab', 'pearl': '713b2130', 'paint4': '7d664af9', 'premix': '5b631c35'},
    {'name': 'Bright Red', 'family': 'Reds', 'rgb': '#793b3b', 'primary': '28fca27b', 'secondary': '7f7b63bb', 'pearl': '1207b54a', 'paint4': 'a309167c', 'premix': '8d9932f9'},
    {'name': 'Bright Sky Blue', 'family': 'Blues', 'rgb': '#40698c', 'primary': 'cdd39e07', 'secondary': '91a0538a', 'pearl': 'd7bb6bc2', 'paint4': 'c51c463d', 'premix': '75cf3a4e'},
    {'name': 'Brilliant Blue', 'family': 'Blues', 'rgb': '#606060', 'primary': 'c96a60a8', 'secondary': '3ae00a85', 'pearl': 'e9cbc7a0', 'paint4': None, 'premix': 'bd9f8bcc'},
    {'name': 'Brilliant Silver', 'family': 'Silvers', 'rgb': '#7b7b7b', 'primary': 'd25216a1', 'secondary': '7b8aa18d', 'pearl': 'e3f289f1', 'paint4': '174812cc', 'premix': '7efb1228'},
    {'name': 'Brown', 'family': 'Other', 'rgb': '#606060', 'primary': '959b9142', 'secondary': 'bce8a442', 'pearl': '4e2faae7', 'paint4': None, 'premix': '746e79e3'},
    {'name': 'Cabernet Red', 'family': 'Reds', 'rgb': '#633b38', 'primary': 'cb39dd49', 'secondary': '684f6c3f', 'pearl': '62374e6e', 'paint4': '93a3455d', 'premix': 'c9c00c2f'},
    {'name': 'Cadet Grey', 'family': 'Greys', 'rgb': '#646464', 'primary': '789c12e4', 'secondary': '24fdb45f', 'pearl': '6e9fa6e1', 'paint4': 'f1061b18', 'premix': '4f17e327'},
    {'name': 'Canary Yellow', 'family': 'Yellows', 'rgb': '#ab932e', 'primary': '7d045893', 'secondary': '9194bd4b', 'pearl': 'dee184d4', 'paint4': None, 'premix': 'f234f703'},
    {'name': 'Candy Red', 'family': 'Reds', 'rgb': '#55161c', 'primary': 'd03471e1', 'secondary': 'b729db02', 'pearl': '45b6809a', 'paint4': '514b0476', 'premix': '5ca1528e'},
    {'name': 'Carrot Orange', 'family': 'Oranges', 'rgb': '#884b32', 'primary': 'e3c925cd', 'secondary': '6421c91a', 'pearl': '74e3d067', 'paint4': 'fdc9e142', 'premix': '5c454232'},
    {'name': 'Chalk Grey', 'family': 'Greys', 'rgb': '#4b4b4b', 'primary': '40b51b42', 'secondary': '3c7d8a27', 'pearl': '8890d680', 'paint4': 'ab8e15dc', 'premix': '78e6d0cc'},
    {'name': 'Champagne', 'family': 'Other', 'rgb': '#5f5649', 'primary': '6e9ebe7f', 'secondary': '0c5512ca', 'pearl': 'cffd2d3e', 'paint4': None, 'premix': '8ec923a1'},
    {'name': 'Charm Pink', 'family': 'Pinks', 'rgb': '#75565a', 'primary': '12c50a32', 'secondary': '1b3633a1', 'pearl': 'dde29fa3', 'paint4': None, 'premix': '95f1aae1'},
    {'name': 'Choco Orange', 'family': 'Oranges', 'rgb': '#606060', 'primary': '2c25fb09', 'secondary': 'bca081c3', 'pearl': '6bb3196f', 'paint4': '84c35615', 'premix': '8ef3e897'},
    {'name': 'Classic Gold', 'family': 'Yellows', 'rgb': '#6a4d2e', 'primary': 'afb08846', 'secondary': '48361ef9', 'pearl': 'ea012580', 'paint4': 'fb09bc48', 'premix': '2ac041b6'},
    {'name': 'Cloud Grey', 'family': 'Greys', 'rgb': '#737373', 'primary': '7ae9878c', 'secondary': 'c10ba4ac', 'pearl': '5d9dbd0b', 'paint4': 'cbedff36', 'premix': '6be0e148'},
    {'name': 'Concrete Grey', 'family': 'Greys', 'rgb': '#5b5b5b', 'primary': 'b65742df', 'secondary': 'd3d82152', 'pearl': 'c91cd6b8', 'paint4': 'ba353b84', 'premix': 'e3758a49'},
    {'name': 'Cotton Brown', 'family': 'Other', 'rgb': '#606060', 'primary': '9c1b93ad', 'secondary': '4612053b', 'pearl': '83b596f4', 'paint4': None, 'premix': 'cd1c5cfb'},
    {'name': 'Cream', 'family': 'Other', 'rgb': '#606060', 'primary': 'e5fe758f', 'secondary': '199deefe', 'pearl': '2ad5a50f', 'paint4': 'a4024e68', 'premix': 'a727aa5f'},
    {'name': 'Cream Gold', 'family': 'Yellows', 'rgb': '#8c683d', 'primary': '6d6a38b2', 'secondary': '61a11b9d', 'pearl': '636d1b28', 'paint4': None, 'premix': '5b7c4521'},
    {'name': 'Crocodile Green', 'family': 'Greens', 'rgb': '#7a865c', 'primary': 'f19439d2', 'secondary': '033ee829', 'pearl': '3e29151b', 'paint4': None, 'premix': '7762abeb'},
    {'name': 'Dark Blue', 'family': 'Blues', 'rgb': '#3b3d45', 'primary': 'e0ce7beb', 'secondary': 'c0ad5bb4', 'pearl': 'ec664350', 'paint4': '18ed2048', 'premix': 'c6752698'},
    {'name': 'Dark Brilliant Blue', 'family': 'Blues', 'rgb': '#2e2e5c', 'primary': '2bcfc26f', 'secondary': '23b242a5', 'pearl': '680b63b4', 'paint4': 'c049bf40', 'premix': 'bc860723'},
    {'name': 'Dark Champagne', 'family': 'Other', 'rgb': '#606060', 'primary': 'b1fcd15f', 'secondary': 'a28fc36b', 'pearl': '47202894', 'paint4': 'cc607c55', 'premix': 'f64acb22'},
    {'name': 'Dark Green', 'family': 'Greens', 'rgb': '#162622', 'primary': '13ac6127', 'secondary': 'ed4073a9', 'pearl': '6e0a9b3e', 'paint4': 'df8e08b5', 'premix': 'ca01fbad'},
    {'name': 'Dark Ivory', 'family': 'Other', 'rgb': '#606060', 'primary': '833381c1', 'secondary': '4f59376f', 'pearl': '63957c69', 'paint4': 'b7d4e2a4', 'premix': '33e156b7'},
    {'name': 'Dark Magenta', 'family': 'Pinks', 'rgb': '#601c3d', 'primary': 'a9d2d2ce', 'secondary': '902b822d', 'pearl': 'fdaad867', 'paint4': None, 'premix': 'e44d85ff'},
    {'name': 'Dark Pink', 'family': 'Pinks', 'rgb': '#606060', 'primary': '4c748211', 'secondary': '2fff28c7', 'pearl': 'a5d96441', 'paint4': None, 'premix': '9f6005c1'},
    {'name': 'Dark Red', 'family': 'Reds', 'rgb': '#471c16', 'primary': 'a50a3f46', 'secondary': '1116fbeb', 'pearl': 'e299a819', 'paint4': '16e3c97c', 'premix': '903358fe'},
    {'name': 'Dark Sea Green', 'family': 'Greens', 'rgb': '#606060', 'primary': 'f468fdfa', 'secondary': 'cfa48d6a', 'pearl': '44abb1d1', 'paint4': None, 'premix': '5cddde00'},
    {'name': 'Dark Silver', 'family': 'Silvers', 'rgb': '#383838', 'primary': '40e49872', 'secondary': 'e4b635f4', 'pearl': '5e36b700', 'paint4': 'e85bb5f8', 'premix': '71533143'},
    {'name': 'Denim Blue', 'family': 'Blues', 'rgb': '#4f5c70', 'primary': '6b8733fa', 'secondary': '676f3f29', 'pearl': '05692c17', 'paint4': '4dbd4bf1', 'premix': '085f5d8e'},
    {'name': 'Desert Brown', 'family': 'Other', 'rgb': '#907c60', 'primary': '2ce8712d', 'secondary': '3c0fa1c2', 'pearl': '1ea04717', 'paint4': '5a9322dc', 'premix': '6ed204b9'},
    {'name': 'Desert Red', 'family': 'Reds', 'rgb': '#7f4f47', 'primary': '4c5cea23', 'secondary': '38def21f', 'pearl': 'b0ad97fd', 'paint4': '694d8d43', 'premix': 'b580883c'},
    {'name': 'Desert Tan', 'family': 'Other', 'rgb': '#ac9a73', 'primary': 'e72ba734', 'secondary': '341451de', 'pearl': '8d40d5d0', 'paint4': '24f22a5b', 'premix': '588c773d'},
    {'name': 'Diamond Blue', 'family': 'Blues', 'rgb': '#606060', 'primary': '8c4f7bbd', 'secondary': 'c1db9c4a', 'pearl': '61249037', 'paint4': 'ce4f7e02', 'premix': '6990484e'},
    {'name': 'Diamond Silver', 'family': 'Silvers', 'rgb': '#606060', 'primary': 'aa4fb29e', 'secondary': '889fc7fb', 'pearl': '4f4c0894', 'paint4': 'e96b56de', 'premix': '78e42a73'},
    {'name': 'Eggplant Purple', 'family': 'Purples', 'rgb': '#322238', 'primary': '97a1cd60', 'secondary': '096c7d28', 'pearl': 'f8b60157', 'paint4': '3c2e6e3b', 'premix': 'e8ab3108'},
    {'name': 'Electric Blue', 'family': 'Blues', 'rgb': '#425f68', 'primary': '2d25cf76', 'secondary': '2639585a', 'pearl': '9d590c01', 'paint4': '9b4d1634', 'premix': '6526cff4'},
    {'name': 'Faded Brown', 'family': 'Other', 'rgb': '#606060', 'primary': '90af56af', 'secondary': 'a9dc6148', 'pearl': '4b7ac7fd', 'paint4': None, 'premix': '163b5d2b'},
    {'name': 'Fire Orange', 'family': 'Oranges', 'rgb': '#76351c', 'primary': 'ca75f9ea', 'secondary': '2e3d211f', 'pearl': '685a91c5', 'paint4': None, 'premix': 'fc4f14f0'},
    {'name': 'Foliage Green', 'family': 'Greens', 'rgb': '#535342', 'primary': '7fbf80c6', 'secondary': '419d22b4', 'pearl': '156c23ee', 'paint4': '44e57eea', 'premix': 'debfa9ac'},
    {'name': 'Forest Green', 'family': 'Greens', 'rgb': '#2a4222', 'primary': '77744027', 'secondary': 'df14a1c3', 'pearl': '5be9d4e7', 'paint4': 'da29d896', 'premix': 'ae125b43'},
    {'name': 'Formula Red', 'family': 'Reds', 'rgb': '#7d2e2e', 'primary': '3feff3e4', 'secondary': '3b9eea1d', 'pearl': 'fb63deda', 'paint4': '2b6cdcf0', 'premix': 'cd77a4f0'},
    {'name': 'French Blue', 'family': 'Blues', 'rgb': '#606060', 'primary': '6845cde6', 'secondary': '66e489d5', 'pearl': '39dec1df', 'paint4': 'c0ea0abc', 'premix': 'a938ae52'},
    {'name': 'Frost White', 'family': 'Whites', 'rgb': '#838383', 'primary': '0ea55bbc', 'secondary': 'a9b1bc70', 'pearl': 'deb43b7a', 'paint4': '7dbda4af', 'premix': '68fea020'},
    {'name': 'Galaxy Blue', 'family': 'Blues', 'rgb': '#403b3d', 'primary': 'fd191627', 'secondary': '613143f7', 'pearl': '26835adb', 'paint4': None, 'premix': '48eaa6af'},
    {'name': 'Garnet Red', 'family': 'Reds', 'rgb': '#532622', 'primary': '0853d6e9', 'secondary': '3fdae19e', 'pearl': '81359947', 'paint4': 'af37e4d8', 'premix': '33d0b3cc'},
    {'name': 'Gold Orange', 'family': 'Oranges', 'rgb': '#926522', 'primary': '6f0c9b22', 'secondary': '74190ad3', 'pearl': '09345edf', 'paint4': None, 'premix': 'f6dc38dd'},
    {'name': 'Golden Brown', 'family': 'Other', 'rgb': '#606060', 'primary': '8ff12fd5', 'secondary': 'b2186488', 'pearl': '9d076023', 'paint4': None, 'premix': 'e2211058'},
    {'name': 'Golden Red', 'family': 'Reds', 'rgb': '#6d493b', 'primary': '55f7b23c', 'secondary': 'daf533e0', 'pearl': 'bc18bab5', 'paint4': None, 'premix': 'e85c02aa'},
    {'name': 'Graceful Red', 'family': 'Reds', 'rgb': '#5f2626', 'primary': 'd839d454', 'secondary': '3dc63f0d', 'pearl': '0585808a', 'paint4': 'b5021892', 'premix': '398d3fe1'},
    {'name': 'Granite Grey', 'family': 'Greys', 'rgb': '#606060', 'primary': 'e5516571', 'secondary': '912a1caa', 'pearl': '0db63da0', 'paint4': None, 'premix': '114b8eed'},
    {'name': 'Graphite Black', 'family': 'Blacks', 'rgb': '#444444', 'primary': 'aa45a056', 'secondary': 'e5f0cdef', 'pearl': 'd892273a', 'paint4': 'd9444619', 'premix': '8fdedc9f'},
    {'name': 'Green', 'family': 'Greens', 'rgb': '#606060', 'primary': '1832a42f', 'secondary': '00cef496', 'pearl': 'b6310fd7', 'paint4': None, 'premix': 'bbf384c4'},
    {'name': 'Gunmetal', 'family': 'Other', 'rgb': '#2e3232', 'primary': 'ca2a1f20', 'secondary': 'aabc8371', 'pearl': '4fd3bdd8', 'paint4': 'b16dfac1', 'premix': '8088c04b'},
    {'name': 'Harbor Blue', 'family': 'Blues', 'rgb': '#434343', 'primary': '82e4a48e', 'secondary': '243d892f', 'pearl': 'b75e9f29', 'paint4': 'a39de819', 'premix': '0909592c'},
    {'name': 'Harbor Grey', 'family': 'Greys', 'rgb': '#767676', 'primary': 'e99c8fa2', 'secondary': '0556a130', 'pearl': 'ddac12bf', 'paint4': 'fffdfbbb', 'premix': '33c7f013'},
    {'name': 'Hickory Brown', 'family': 'Other', 'rgb': '#606060', 'primary': '005d8ca0', 'secondary': '560fe844', 'pearl': '03d973ca', 'paint4': None, 'premix': '6e365b31'},
    {'name': 'Highland Green', 'family': 'Greens', 'rgb': '#263d32', 'primary': '2c2437ca', 'secondary': '2a355978', 'pearl': '5ac69449', 'paint4': None, 'premix': '96f66067'},
    {'name': 'Honey Beige', 'family': 'Beiges', 'rgb': '#756a5c', 'primary': '4dc7a192', 'secondary': 'a7c6c45b', 'pearl': '8904ff5b', 'paint4': None, 'premix': '3826c923'},
    {'name': 'Honey Yellow', 'family': 'Yellows', 'rgb': '#9e732e', 'primary': '1c5bbf5a', 'secondary': '216a0015', 'pearl': '7f99b298', 'paint4': '482f3226', 'premix': '5a7c680d'},
    {'name': 'Hot Pink', 'family': 'Pinks', 'rgb': '#88264b', 'primary': '666809c5', 'secondary': '824ce3fb', 'pearl': '446817d4', 'paint4': None, 'premix': 'ab4f7993'},
    {'name': 'Hunter Green', 'family': 'Greens', 'rgb': '#404f26', 'primary': 'e57d2029', 'secondary': '1058f856', 'pearl': 'fbdee690', 'paint4': None, 'premix': '0d627667'},
    {'name': 'Ice Green', 'family': 'Greens', 'rgb': '#606060', 'primary': '6fae7f51', 'secondary': '9bc3691b', 'pearl': '4e484e62', 'paint4': None, 'premix': '2f67f0dc'},
    {'name': 'Inca Silver', 'family': 'Silvers', 'rgb': '#3e3e3e', 'primary': '3725a52d', 'secondary': '80a20685', 'pearl': '4984b450', 'paint4': 'a0c98af9', 'premix': '5bc11c8a'},
    {'name': 'Indigo', 'family': 'Blues', 'rgb': '#4b265f', 'primary': '360cc493', 'secondary': '38edd550', 'pearl': '41e31298', 'paint4': None, 'premix': '8236ebf5'},
    {'name': 'Ink Black', 'family': 'Blacks', 'rgb': '#323232', 'primary': '8c773885', 'secondary': 'fe99fbe0', 'pearl': '7d8d706c', 'paint4': 'cd232200', 'premix': '06c0ff6b'},
    {'name': 'Iron Grey', 'family': 'Greys', 'rgb': '#555555', 'primary': 'e327842a', 'secondary': '970c0351', 'pearl': '3f090650', 'paint4': 'ae719636', 'premix': '39b50ad0'},
    {'name': 'Ivory Beige', 'family': 'Beiges', 'rgb': '#606060', 'primary': 'aa23d3f0', 'secondary': '497ef6ca', 'pearl': 'cdfe7ba1', 'paint4': None, 'premix': '76c1b270'},
    {'name': 'Jungle Green', 'family': 'Greens', 'rgb': '#45554b', 'primary': 'e982cb09', 'secondary': '4e7c4a1b', 'pearl': '9171a2a7', 'paint4': '1cc19176', 'premix': '4670e340'},
    {'name': 'Lava Grey', 'family': 'Greys', 'rgb': '#606060', 'primary': '280e962e', 'secondary': '77d945f7', 'pearl': '9529f659', 'paint4': None, 'premix': '7b1bf6c4'},
    {'name': 'Lava Red', 'family': 'Reds', 'rgb': '#864235', 'primary': '4ab71456', 'secondary': '6dee263b', 'pearl': 'c451444e', 'paint4': '07124e63', 'premix': '7cccb525'},
    {'name': 'Lemon Yellow', 'family': 'Yellows', 'rgb': '#a09d1c', 'primary': '176c8ed0', 'secondary': 'cd3686b9', 'pearl': '9ed03393', 'paint4': '1aa5a374', 'premix': 'd40a35ba'},
    {'name': 'Light Brown', 'family': 'Other', 'rgb': '#606060', 'primary': '4ef77445', 'secondary': 'ba08acb5', 'pearl': '973abd8d', 'paint4': None, 'premix': 'b45697f2'},
    {'name': 'Light Deep Pink', 'family': 'Pinks', 'rgb': '#606060', 'primary': '492dc765', 'secondary': '8ff9c316', 'pearl': 'a7f98152', 'paint4': None, 'premix': '2d1f4577'},
    {'name': 'Light Turquoise', 'family': 'Blues', 'rgb': '#606060', 'primary': 'c8f9de8d', 'secondary': 'c9bd661d', 'pearl': 'df241e6f', 'paint4': None, 'premix': 'e23834a7'},
    {'name': 'Lightning Blue', 'family': 'Blues', 'rgb': '#223860', 'primary': '05d44796', 'secondary': 'c1f7362b', 'pearl': 'b20657f0', 'paint4': 'e3a78784', 'premix': '6d507b8f'},
    {'name': 'Lime', 'family': 'Greens', 'rgb': '#537f22', 'primary': '191948e6', 'secondary': '642d30a9', 'pearl': 'c3f51c6f', 'paint4': '28e5ea1d', 'premix': 'af1ff4a3'},
    {'name': 'Lime Green', 'family': 'Greens', 'rgb': '#385522', 'primary': '0237f55a', 'secondary': 'c219bcb6', 'pearl': 'a08e7a7c', 'paint4': '34c93ebe', 'premix': '9eb8752b'},
    {'name': 'London Grey', 'family': 'Greys', 'rgb': '#606060', 'primary': 'da745d12', 'secondary': '19847758', 'pearl': 'cbe1c2bc', 'paint4': 'be339973', 'premix': '9b95d2d1'},
    {'name': 'Mahogany', 'family': 'Other', 'rgb': '#4f2e32', 'primary': '23770bfb', 'secondary': 'c141d669', 'pearl': '064854b8', 'paint4': 'e329dd42', 'premix': '63556626'},
    {'name': 'Mariner Blue', 'family': 'Blues', 'rgb': '#606060', 'primary': '0d765106', 'secondary': '7e1a3787', 'pearl': 'a59e3956', 'paint4': '04376d86', 'premix': '21f6f019'},
    {'name': 'Maroon', 'family': 'Reds', 'rgb': '#603840', 'primary': '4d51534e', 'secondary': '23c534c5', 'pearl': '4531479e', 'paint4': '158511a0', 'premix': '0c42580c'},
    {'name': 'Medium Brown', 'family': 'Other', 'rgb': '#606060', 'primary': '63a102be', 'secondary': '37939ecd', 'pearl': '7ca832de', 'paint4': None, 'premix': '0e1c3b6e'},
    {'name': 'Medium Pink', 'family': 'Pinks', 'rgb': '#75324d', 'primary': 'e786f4a7', 'secondary': '352b87a5', 'pearl': '29cf815d', 'paint4': None, 'premix': 'c72f2bb7'},
    {'name': 'Met Blue', 'family': 'Blues', 'rgb': '#3d4056', 'primary': 'f2eb6442', 'secondary': '27126dc4', 'pearl': 'f408072e', 'paint4': '2887e5dc', 'premix': 'ae7b6c94'},
    {'name': 'Midnight Blue', 'family': 'Blues', 'rgb': '#2a2a42', 'primary': '88a79028', 'secondary': 'b32eb152', 'pearl': '9eb2f2a2', 'paint4': '2a894102', 'premix': 'a2debe69'},
    {'name': 'Midnight Dark Blue', 'family': 'Blues', 'rgb': '#0d0d16', 'primary': '437cc828', 'secondary': '1b3e74e5', 'pearl': '376d5961', 'paint4': '9812b562', 'premix': 'b03a50ba'},
    {'name': 'Midnight Silver', 'family': 'Silvers', 'rgb': '#2b2b2b', 'primary': '8816e209', 'secondary': 'a38ab2c4', 'pearl': 'b833a393', 'paint4': '8e648173', 'premix': 'c0850b14'},
    {'name': 'Mist Blue', 'family': 'Blues', 'rgb': '#606060', 'primary': '985291f4', 'secondary': '08751fe6', 'pearl': '0edd268e', 'paint4': None, 'premix': '851dc47b'},
    {'name': 'Mocha Brown', 'family': 'Other', 'rgb': '#606060', 'primary': '1352ea71', 'secondary': '77b04626', 'pearl': '7bce6ebc', 'paint4': '3b8e8625', 'premix': '527a5e25'},
    {'name': 'Moss Brown', 'family': 'Other', 'rgb': '#585345', 'primary': '685311de', 'secondary': '6e8d1a1a', 'pearl': '56a31ab5', 'paint4': '69e062bf', 'premix': 'dde7621b'},
    {'name': 'Mustard Yellow', 'family': 'Yellows', 'rgb': '#606060', 'primary': '086171a9', 'secondary': '5d1059c8', 'pearl': 'b51c9ee9', 'paint4': None, 'premix': '2b851562'},
    {'name': 'Nautical Blue', 'family': 'Blues', 'rgb': '#38404b', 'primary': '4442482f', 'secondary': 'c17fa3f7', 'pearl': '30ceea4b', 'paint4': 'ba389a28', 'premix': 'fca8db81'},
    {'name': 'Navy Blue', 'family': 'Blues', 'rgb': '#704f55', 'primary': '4101fed5', 'secondary': '102d7767', 'pearl': '8fd64884', 'paint4': None, 'premix': '3a44d512'},
    {'name': 'Nightshade Blue', 'family': 'Blues', 'rgb': '#383538', 'primary': 'b74cbcb6', 'secondary': '3f5ebc00', 'pearl': '24104e0c', 'paint4': '3bc4b14d', 'premix': '31088841'},
    {'name': 'Oat Beige', 'family': 'Beiges', 'rgb': '#757060', 'primary': 'e4e3b01a', 'secondary': 'b68fc07c', 'pearl': '92715435', 'paint4': '5b897396', 'premix': '6512b89b'},
    {'name': 'Off White', 'family': 'Whites', 'rgb': '#8f8f8f', 'primary': '07446f7b', 'secondary': '5efdceed', 'pearl': 'f124d5aa', 'paint4': '3de3284b', 'premix': '96399958'},
    {'name': 'Olive Army Green', 'family': 'Greens', 'rgb': '#474735', 'primary': 'b40adb77', 'secondary': '65153ed5', 'pearl': '95d92f4b', 'paint4': 'b4f5dbf5', 'premix': 'da42f3ac'},
    {'name': 'Olive Drab', 'family': 'Greens', 'rgb': '#4d4532', 'primary': 'e8f50cf5', 'secondary': '77e58ca7', 'pearl': '4580220b', 'paint4': 'c4757933', 'premix': '2972e54f'},
    {'name': 'Olive Green', 'family': 'Greens', 'rgb': '#424935', 'primary': '2a143911', 'secondary': 'ea8df655', 'pearl': '4b2f4519', 'paint4': 'a9ab7e33', 'premix': 'e9216940'},
    {'name': 'Onyx Black', 'family': 'Blacks', 'rgb': '#3c3c3c', 'primary': '3942e5ed', 'secondary': '353303f8', 'pearl': 'cebd7aa0', 'paint4': 'c4f16a96', 'premix': '99427963'},
    {'name': 'Orange', 'family': 'Oranges', 'rgb': '#693d2a', 'primary': 'f8cae7ec', 'secondary': '8bba92cc', 'pearl': '87357a6e', 'paint4': '6c89e4de', 'premix': '2c7059a4'},
    {'name': 'Orange Burst', 'family': 'Oranges', 'rgb': '#783522', 'primary': '095a1dc5', 'secondary': 'a7f382f9', 'pearl': 'b80738eb', 'paint4': 'ab86e016', 'premix': 'a948c0c9'},
    {'name': 'Oyster Beige', 'family': 'Beiges', 'rgb': '#606060', 'primary': 'dbf4208d', 'secondary': '3d146563', 'pearl': 'f41738ab', 'paint4': None, 'premix': 'cf55919b'},
    {'name': 'Pale Grey Pink', 'family': 'Pinks', 'rgb': '#714b4d', 'primary': 'a3889e66', 'secondary': 'c4826043', 'pearl': '7d22dd98', 'paint4': None, 'premix': '1ac0bf56'},
    {'name': 'Parakeet Green', 'family': 'Greens', 'rgb': '#606060', 'primary': '8c52d264', 'secondary': 'a0b540df', 'pearl': '7ba231a2', 'paint4': None, 'premix': 'bca20fbf'},
    {'name': 'Pear Green', 'family': 'Greens', 'rgb': '#405500', 'primary': '8f38c3a3', 'secondary': 'd15a8340', 'pearl': '3a1b0582', 'paint4': None, 'premix': 'd7ce7587'},
    {'name': 'Pearl River Grey', 'family': 'Greys', 'rgb': '#595959', 'primary': '40e07cac', 'secondary': '3ccb9b04', 'pearl': '824745fc', 'paint4': '0fc8d175', 'premix': 'da24fc16'},
    {'name': 'Persian Pink', 'family': 'Pinks', 'rgb': '#606060', 'primary': '0640caf8', 'secondary': '752e66b3', 'pearl': 'e682cdd8', 'paint4': None, 'premix': '34869a4d'},
    {'name': 'Planet Blue', 'family': 'Blues', 'rgb': '#406570', 'primary': 'ce73dbef', 'secondary': '1ce4c76e', 'pearl': '4e0e8978', 'paint4': None, 'premix': 'b4241f4f'},
    {'name': 'Plum Red', 'family': 'Reds', 'rgb': '#402a2a', 'primary': 'bf01eb6e', 'secondary': '91282967', 'pearl': '745f439d', 'paint4': 'b18ee4c1', 'premix': '59b4f723'},
    {'name': 'Pueblo Beige', 'family': 'Beiges', 'rgb': '#606060', 'primary': 'ed8bc801', 'secondary': 'fb361f37', 'pearl': '7015a643', 'paint4': None, 'premix': '35d643cf'},
    {'name': 'Pure Black', 'family': 'Blacks', 'rgb': '#363636', 'primary': '7edeed60', 'secondary': 'f4c66348', 'pearl': '5abd7fef', 'paint4': '715fd87b', 'premix': '20355a33'},
    {'name': 'Pure Violet', 'family': 'Purples', 'rgb': '#606060', 'primary': '04c6f686', 'secondary': 'f22bc299', 'pearl': '61a70619', 'paint4': None, 'premix': '9b26bde6'},
    {'name': 'Pure White', 'family': 'Whites', 'rgb': '#8c8c8c', 'primary': 'bf536a49', 'secondary': '5fa909bf', 'pearl': 'fdcfc205', 'paint4': 'c47597f9', 'premix': '4bcb5b6d'},
    {'name': 'Purple Blue', 'family': 'Blues', 'rgb': '#2a2642', 'primary': '708f9750', 'secondary': '6195724a', 'pearl': 'fc95a6c3', 'paint4': None, 'premix': 'e1637d9f'},
    {'name': 'Purple Met', 'family': 'Other', 'rgb': '#2a0d35', 'primary': '74df1045', 'secondary': 'b5ce070f', 'pearl': '27dfafb3', 'paint4': None, 'premix': 'ca47bc0e'},
    {'name': 'Quartz Grey', 'family': 'Greys', 'rgb': '#606060', 'primary': 'b92d25d9', 'secondary': 'fe598edb', 'pearl': '1cbe2760', 'paint4': '2cb79d89', 'premix': '2d6fb196'},
    {'name': 'Race Yellow', 'family': 'Yellows', 'rgb': '#8f7026', 'primary': '4177f85d', 'secondary': 'a02c4799', 'pearl': 'f290da18', 'paint4': 'e36310db', 'premix': '48f8720e'},
    {'name': 'Racing Green', 'family': 'Greens', 'rgb': '#384735', 'primary': 'c46c1698', 'secondary': 'f6728940', 'pearl': '6876ce1e', 'paint4': '6155b784', 'premix': 'aef8801f'},
    {'name': 'Raven Black', 'family': 'Blacks', 'rgb': '#2a2a2a', 'primary': '5d8e1a9b', 'secondary': 'cc441d91', 'pearl': '7782468c', 'paint4': '65dee3a7', 'premix': 'f7afc2f5'},
    {'name': 'Red', 'family': 'Reds', 'rgb': '#752a2a', 'primary': '3faff71e', 'secondary': 'a0789ad9', 'pearl': '38e0f8b0', 'paint4': '88ecaf9e', 'premix': '51473c0e'},
    {'name': 'Resolution Blue', 'family': 'Blues', 'rgb': '#1c3269', 'primary': '187d35d3', 'secondary': '1128f376', 'pearl': 'a37ef5a2', 'paint4': '78c468e1', 'premix': '11a4dcd6'},
    {'name': 'Rhino Grey', 'family': 'Greys', 'rgb': '#7c7c7c', 'primary': 'b2e20a03', 'secondary': 'f61f5bcd', 'pearl': '891a4a6d', 'paint4': 'd282ba9b', 'premix': '9ac4e4cc'},
    {'name': 'Rose Pink', 'family': 'Pinks', 'rgb': '#606060', 'primary': 'eb9c716f', 'secondary': '559bebac', 'pearl': 'a01046d4', 'paint4': '737fd0ee', 'premix': 'e9e4aef1'},
    {'name': 'Russian Violet', 'family': 'Purples', 'rgb': '#606060', 'primary': '770c1605', 'secondary': 'a84c8a88', 'pearl': 'edc8367b', 'paint4': None, 'premix': '9c9f2a83'},
    {'name': 'Rust Orange', 'family': 'Oranges', 'rgb': '#606060', 'primary': '3dbbb07d', 'secondary': '14ec8e1d', 'pearl': '622b6545', 'paint4': None, 'premix': '98048ec8'},
    {'name': 'Sage Green', 'family': 'Greens', 'rgb': '#515a45', 'primary': '05a3b9be', 'secondary': 'a18e9c98', 'pearl': 'd59e8de7', 'paint4': None, 'premix': 'e47019f7'},
    {'name': 'Salmon Pink', 'family': 'Pinks', 'rgb': '#606060', 'primary': 'b68adf1b', 'secondary': '9777b993', 'pearl': '2cf34aa8', 'paint4': None, 'premix': '45efc3af'},
    {'name': 'Saxony Blue', 'family': 'Blues', 'rgb': '#2a3247', 'primary': 'fe1049af', 'secondary': '4c0317b7', 'pearl': '218e39ca', 'paint4': '8ccc0228', 'premix': 'd06b2f29'},
    {'name': 'Sea Green', 'family': 'Greens', 'rgb': '#263835', 'primary': '4b777cae', 'secondary': 'e4c98211', 'pearl': '5fe0cdce', 'paint4': 'dbbdd9d9', 'premix': '000de7af'},
    {'name': 'Sea Wash', 'family': 'Other', 'rgb': '#5e8178', 'primary': 'c6f36797', 'secondary': '10e76cf8', 'pearl': '96322eb7', 'paint4': None, 'premix': '4908307c'},
    {'name': 'Shadow Silver', 'family': 'Silvers', 'rgb': '#505050', 'primary': '3f8f0105', 'secondary': '3472e716', 'pearl': '274d825e', 'paint4': '6d9de6ae', 'premix': '9b1c5bd5'},
    {'name': 'Silver', 'family': 'Silvers', 'rgb': '#5b5b5b', 'primary': '0ce57bbb', 'secondary': 'b2fca22a', 'pearl': '0a73bfcd', 'paint4': '910d22be', 'premix': 'd63354e6'},
    {'name': 'Slime Green', 'family': 'Greens', 'rgb': '#606060', 'primary': '830cdbd4', 'secondary': 'abb93093', 'pearl': '2d20c308', 'paint4': '77ddb048', 'premix': '252bdbae'},
    {'name': 'Smoke Grey', 'family': 'Greys', 'rgb': '#606060', 'primary': '2f0de63e', 'secondary': 'b265c5d6', 'pearl': '1124481a', 'paint4': None, 'premix': 'dfb7d22d'},
    {'name': 'Space Blue', 'family': 'Blues', 'rgb': '#2a3542', 'primary': '83981de4', 'secondary': '1d585bcf', 'pearl': '4c351667', 'paint4': '9c17668c', 'premix': '2bde2353'},
    {'name': 'Spinnaker Blue', 'family': 'Blues', 'rgb': '#3b4f63', 'primary': 'f2fce65a', 'secondary': '7999e0ff', 'pearl': '4a253578', 'paint4': 'ded80727', 'premix': '55999638'},
    {'name': 'Steel Blue', 'family': 'Blues', 'rgb': '#555555', 'primary': 'a3397ba1', 'secondary': '70fb1252', 'pearl': '49208ba3', 'paint4': '42553ecd', 'premix': '3a4b98a3'},
    {'name': 'Steel Grey', 'family': 'Greys', 'rgb': '#484848', 'primary': '654eb661', 'secondary': '201d1cb3', 'pearl': 'a0964aea', 'paint4': 'f7a4905e', 'premix': 'c9bbbe87'},
    {'name': 'Stone Silver', 'family': 'Silvers', 'rgb': '#3a3a3a', 'primary': '56af9f80', 'secondary': 'e3b32568', 'pearl': 'd3a5ff32', 'paint4': '0a25f5f6', 'premix': '90d94a47'},
    {'name': 'Storm Grey', 'family': 'Greys', 'rgb': '#606060', 'primary': '610d0f3f', 'secondary': '3d404a8a', 'pearl': '6fe5b9e8', 'paint4': '251a5a1f', 'premix': 'cddcd31d'},
    {'name': 'Sunrise Orange', 'family': 'Oranges', 'rgb': '#606060', 'primary': '00a2cf66', 'secondary': '87f03261', 'pearl': '239f6a5e', 'paint4': '2ade472a', 'premix': '8efee9c8'},
    {'name': 'Surf Blue', 'family': 'Blues', 'rgb': '#475662', 'primary': '7f3586b2', 'secondary': '59208c6f', 'pearl': '5ba793f6', 'paint4': None, 'premix': '0c8b7273'},
    {'name': 'Tanker Blue', 'family': 'Blues', 'rgb': '#606060', 'primary': '8cebbab4', 'secondary': 'b32964ef', 'pearl': '05fa19be', 'paint4': 'ea25350e', 'premix': 'fb1e2b25'},
    {'name': 'Tanker Brown', 'family': 'Other', 'rgb': '#606060', 'primary': '0418a8e1', 'secondary': '19ae8724', 'pearl': '40a78cf0', 'paint4': 'c1ae2a49', 'premix': '79d820f5'},
    {'name': 'Tanker Green', 'family': 'Greens', 'rgb': '#353d26', 'primary': 'ec4e697b', 'secondary': '609ba2ed', 'pearl': 'f11d620f', 'paint4': '17657ebd', 'premix': 'c1497ac7'},
    {'name': 'Taxi Yellow', 'family': 'Yellows', 'rgb': '#97531c', 'primary': '79b22037', 'secondary': 'faa46813', 'pearl': '6f3318e6', 'paint4': 'f249d33a', 'premix': '624a1458'},
    {'name': 'Thunder Beige', 'family': 'Browns', 'rgb': '#756d61', 'primary': '2548eab1', 'secondary': 'de767feb', 'pearl': '374ded92', 'paint4': '6668515e', 'premix': 'cea6783e'},
    {'name': 'Torero Red', 'family': 'Reds', 'rgb': '#7a2222', 'primary': '31cf6d0f', 'secondary': 'cc6d7103', 'pearl': '02cfa8f9', 'paint4': 'eaf431ab', 'premix': '4bde6f53'},
    {'name': 'Torino Red', 'family': 'Reds', 'rgb': '#632a26', 'primary': '5a7e41de', 'secondary': '4f348581', 'pearl': '8b991087', 'paint4': '616a7899', 'premix': '026f8598'},
    {'name': 'Turquoise', 'family': 'Blues', 'rgb': '#3d6066', 'primary': '9c98a383', 'secondary': '9a9c4d0b', 'pearl': '7fac3bfc', 'paint4': None, 'premix': 'ee89ecc8'},
    {'name': 'Ultra Blue', 'family': 'Blues', 'rgb': '#2a3251', 'primary': '6dd1e799', 'secondary': 'd6eb51ea', 'pearl': '781fd6f7', 'paint4': '372301f3', 'premix': '28538fa5'},
    {'name': 'Uniform Green', 'family': 'Greens', 'rgb': '#606060', 'primary': '2382ce0f', 'secondary': 'd9649000', 'pearl': '30995ff5', 'paint4': None, 'premix': '25ca30e3'},
    {'name': 'Util Green', 'family': 'Greens', 'rgb': '#8e8f8b', 'primary': '27e2751e', 'secondary': '87baf20e', 'pearl': 'cde870d6', 'paint4': '3ce5cce7', 'premix': '4469a889'},
    {'name': 'White', 'family': 'Whites', 'rgb': '#888888', 'primary': '7607d92b', 'secondary': '9f1b818e', 'pearl': '87df3c39', 'paint4': 'f53403d1', 'premix': '5135bb3f'},
    {'name': 'Wine Red', 'family': 'Reds', 'rgb': '#603822', 'primary': 'c25df5f3', 'secondary': '347bf5bc', 'pearl': 'a9e6538d', 'paint4': 'ff0c4290', 'premix': '55d25904'},
    {'name': 'Worn Blue', 'family': 'Blues', 'rgb': '#606060', 'primary': '34b1a373', 'secondary': '48723000', 'pearl': '911603cc', 'paint4': 'e59d00b8', 'premix': 'ba245879'},
    {'name': 'Worn Brown', 'family': 'Other', 'rgb': '#606060', 'primary': '6f3d6784', 'secondary': 'acfe2841', 'pearl': '2c51e528', 'paint4': '81f06d4a', 'premix': '74362b78'},
    {'name': 'Worn Green', 'family': 'Greens', 'rgb': '#606060', 'primary': '853d5db6', 'secondary': '82ca6f13', 'pearl': '4b092cd6', 'paint4': None, 'premix': '181826c5'},
    {'name': 'Worn Orange', 'family': 'Oranges', 'rgb': '#606060', 'primary': 'e1d3fd20', 'secondary': 'dd5b67a7', 'pearl': '04ccecca', 'paint4': None, 'premix': '8d0418ba'},
    {'name': 'Worn Red', 'family': 'Reds', 'rgb': '#733838', 'primary': '8ba3a6cd', 'secondary': '90e342b5', 'pearl': '9c2bc85c', 'paint4': None, 'premix': '5ce1ea6f'},
    {'name': 'Yellow Bird', 'family': 'Other', 'rgb': '#606060', 'primary': '2d25e1b9', 'secondary': '2a66bb19', 'pearl': 'fb481c27', 'paint4': None, 'premix': '443d5e3c'},
    {'name': 'Yellow Bronze', 'family': 'Browns', 'rgb': '#5c4222', 'primary': 'f7fc7cc2', 'secondary': 'a6a01a37', 'pearl': '16ee696f', 'paint4': '43821c95', 'premix': 'cccf2185'},
)
