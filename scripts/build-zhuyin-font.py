"""Build the self-hosted Campus Zhuyin subsets with fontTools and Brotli."""

import argparse
import re
from collections import defaultdict
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont


root = Path(__file__).resolve().parents[1]
source = root / 'src'
output = source / 'fonts'
output.mkdir(exist_ok=True)
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check', action='store_true', help='verify existing WOFF2 glyphs without rebuilding')
parser.add_argument('--source', type=Path, default=Path('/usr/share/fonts/opentype/noto'))
options = parser.parse_args()
directory = options.source
width, ascent, descent = 1580, 940, -180
tones = 'ˊˇˋ˙'


def open_tc(style):
    font = TTFont(directory / f'NotoSansCJK-{style}.ttc', fontNumber=3)
    assert font['name'].getDebugName(6) == f'NotoSansCJKtc-{style}'
    assert font['name'].getDebugName(5).startswith('Version 2.004;')
    return font


han = open_tc('Regular')
symbols = open_tc('Bold')
outlines = han.getGlyphSet()
cmap = han.getBestCmap()
defaults = {char: sound for line in (source / 'lib/unihan-zhuyin.txt').read_text().splitlines()
            for sound, chars in [line.split()] for char in chars if ord(char) in cmap}
words = (source / 'lib/zhuyin-words.txt').read_text()
alternates = defaultdict(dict)
for row in words.splitlines():
    char, sound, feature, *terms = row.split()
    assert terms and all(char in term for term in terms), row
    if feature == 'base':
        assert sound == defaults[char], row
    else:
        assert re.fullmatch('ss0[1-9]', feature) and feature not in alternates[char], row
        assert sound != defaults[char], row
        alternates[char][feature] = sound


def outline(glyph, scale=1, shift_x=0, shift_y=0):
    pen = TTGlyphPen(None)
    quadratic = Cu2QuPen(pen, max_err=1, reverse_direction=True)
    glyph.draw(TransformPen(quadratic, (scale, 0, 0, scale, shift_x, shift_y)))
    return pen.glyph()


def phonetic(char):
    glyphs = symbols.getGlyphSet()
    glyph = glyphs[symbols.getBestCmap()[ord(char)]]
    bounds = BoundsPen(glyphs)
    glyph.draw(bounds)
    left, bottom, right, top = bounds.bounds
    scale = .36 if char not in tones else (100 if char == '˙' else 188) / (right - left)
    return outline(glyph, scale, -scale * (left + right) / 2, -scale * (bottom + top) / 2)


def components(sound):
    letters = sound.strip(tones)
    assert 1 <= len(letters) <= 3 and re.fullmatch('˙?[ㄅ-ㄩ]+[ˊˇˋ]?', sound), sound
    neutral = sound.startswith('˙')
    step = 335 if neutral and len(letters) == 3 else 350
    top = 380 + (len(letters) - 1) * step // 2 - (60 if neutral else 0)
    if neutral:
        yield '˙', 1168, top + 226
    for index, letter in enumerate(letters):
        yield letter, 1168, top - index * step
    if sound[-1] in tones:
        yield sound[-1], 1440, top - (len(letters) - 1) * step + step // 2


def verify(asset, chars):
    font = TTFont(asset)
    mapping = font.getBestCmap()
    assert set(mapping) == set(map(ord, chars)), f'{asset}: stale character coverage'
    glyphs = font['glyf']
    substitutions = {}
    if 'GSUB' in font:
        layout = font['GSUB'].table
        for record in layout.FeatureList.FeatureRecord:
            lookup, = record.Feature.LookupListIndex
            substitutions[record.FeatureTag] = layout.LookupList.Lookup[lookup].SubTable[0].mapping
    checked = {}
    for char in chars:
        base = mapping[ord(char)]
        for feature, sound in {'': defaults[char], **alternates.get(char, {})}.items():
            target = substitutions[feature][base] if feature else base
            glyph = glyphs[target]
            assert 0 <= glyph.xMin < glyph.xMax < width and descent <= glyph.yMin < glyph.yMax <= ascent, char
            body, *marks = glyph.components
            assert body.glyphName == glyphs[base].components[0].glyphName, char
            lower_edge = ascent
            for mark, (symbol, pos_x, pos_y) in zip(marks, components(sound), strict=True):
                assert (mark.x, mark.y) == (pos_x, pos_y), (char, sound)
                if symbol not in 'ˊˇˋ':
                    assert mark.y + glyphs[mark.glyphName].yMax < lower_edge, (char, sound)
                    lower_edge = mark.y + glyphs[mark.glyphName].yMin
                if symbol not in checked:
                    assert glyphs[mark.glyphName].coordinates == phonetic(symbol).coordinates, symbol
                    checked[symbol] = mark.glyphName
                assert checked[symbol] == mark.glyphName, (char, feature, sound)
    print(asset.name, len(chars), asset.stat().st_size, flush=True)


def build(name, chars):
    asset = output / f'campus-zhuyin-{name}.woff2'
    if options.check:
        return verify(asset, chars)
    glyphs = {'.notdef': TTGlyphPen(None).glyph()}
    mapping = {}
    rules = defaultdict(list)
    for char in sorted(chars):
        base = f'uni{ord(char):04X}'
        mapping[ord(char)] = base
        glyphs[base + '.han'] = outline(outlines[cmap[ord(char)]])
        for feature, sound in {'': defaults[char], **alternates.get(char, {})}.items():
            pen = TTGlyphPen(glyphs)
            pen.addComponent(base + '.han', (1, 0, 0, 1, 0, 0))
            for symbol, pos_x, pos_y in components(sound):
                key = f'symbol{ord(symbol)}'
                if key not in glyphs:
                    glyphs[key] = phonetic(symbol)
                pen.addComponent(key, (1, 0, 0, 1, pos_x, pos_y))
            target = base if not feature else f'{base}.{feature}'
            glyphs[target] = pen.glyph()
            if feature:
                rules[feature].append(f'sub {base} by {target};')

    builder = FontBuilder(1000, isTTF=True)
    builder.setupGlyphOrder(list(glyphs))
    builder.setupCharacterMap(mapping)
    builder.setupGlyf(glyphs)
    builder.setupHorizontalMetrics({key: (width, glyph.xMin) for key, glyph in glyphs.items()})
    builder.setupHorizontalHeader(ascent=ascent, descent=descent)
    family = f'Campus Zhuyin {name}'
    builder.setupNameTable({
        'familyName': family, 'styleName': 'Regular', 'fullName': family,
        'psName': family.replace(' ', ''), 'version': 'Version 1.000',
        'copyright': han['name'].getDebugName(0), 'licenseDescription': han['name'].getDebugName(13),
        'licenseInfoURL': han['name'].getDebugName(14),
    })
    builder.setupOS2(sTypoAscender=ascent, sTypoDescender=descent, usWinAscent=ascent, usWinDescent=-descent)
    builder.setupPost(keepGlyphNames=False)
    if rules:
        builder.addOpenTypeFeatures('languagesystem DFLT dflt; languagesystem hani dflt;\n' + ''.join(
            f'feature {tag} {{ {" ".join(subs)} }} {tag};\n' for tag, subs in rules.items()))
    builder.font['head'].created = builder.font['head'].modified = han['head'].created
    builder.font.recalcTimestamp = False
    builder.font.flavor = 'woff2'
    builder.save(asset)
    verify(asset, chars)


def common(char):
    try:
        return b'\xa4\x40' <= char.encode('big5') <= b'\xc6\x7e'
    except UnicodeEncodeError:
        return False


ui = set(words)
for path in source.rglob('*.ts*'):
    if '__tests__' not in path.parts:
        ui.update(path.read_text())
core = ui.intersection(defaults)
build('core', core)
extended = defaultdict(set)
for char in defaults.keys() - core:
    start = ord(char) & ~0xfff
    group = 'common' if common(char) else f'{start:X}-{start + 0xfff:X}' if start < 0x10000 else '20000-3FFFF'
    extended[group].add(char)
for name, chars in sorted(extended.items()):
    build(name, chars)
