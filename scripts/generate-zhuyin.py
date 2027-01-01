"""Generate src/lib/unihan-zhuyin.txt from Unicode 15.1 Unihan_Readings and ICU 74.2."""

import re
import subprocess
import sys
from collections import defaultdict


groups = defaultdict(list)
for line in sys.stdin:
    if '\tkMandarin\t' in line:
        code, _, *readings = line.split()
        groups[readings[-1]].append(chr(int(code[2:], 16)))

if not groups:
    sys.exit('Pipe Unihan_Readings.txt into this script.')

converted = subprocess.check_output(
    ['uconv', '-x', 'Latin-Bopomofo'], input='\n'.join(groups), text=True,
)
syllables = defaultdict(list)
for characters, reading in zip(groups.values(), converted.splitlines(), strict=True):
    if not re.fullmatch('[ㄅ-ㄩ]{1,3}[ˊˇˋ˙]?', reading):
        print('Skipped unsupported syllable:', reading, *characters, file=sys.stderr)
        continue
    if reading.endswith('˙'):
        reading = '˙' + reading[:-1]
    syllables[reading].extend(characters)

for reading, characters in sorted(syllables.items()):
    print(reading, ''.join(sorted(characters)))
