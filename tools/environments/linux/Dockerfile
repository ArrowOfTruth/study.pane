# Everything that checks, tests, and builds the pane and its Android app, in one Linux image.
# tools/environments/container.py makes it and uses it: python tools/environments/container.py image
#
# Always the newest that has been out for 3 days, ON PURPOSE: no version is written here. What has
# one is in the lists that updates.py keeps: package-lock.json, standards.txt, standards.lock.json,
# requirements.txt, libs.txt, set.up.json, and the two Android names in build_app.py. Ubuntu, and
# what comes from it (Java and Python too), can't wait: it's the newest it has. Everyone can read
# this file, so nothing private goes in it.
FROM ubuntu:latest

# Ubuntu's own packages, with the newest Java it has
RUN printf 'Acquire::Retries "3";\nAcquire::http::Timeout "30";\n' > /etc/apt/apt.conf.d/80held-up \
 && apt-get update -q \
 && export DEBIAN_FRONTEND=noninteractive \
 && java=$(apt-cache search --names-only '^openjdk-[0-9]+-jdk-headless$' | cut -d' ' -f1 | sort -V | tail -1) \
 && apt-get install -y -q --no-install-recommends \
      ca-certificates curl ffmpeg git "$java" python3 python3-venv unzip xz-utils \
 && rm -rf /var/lib/apt/lists/*
SHELL ["/bin/bash", "-euo", "pipefail", "-c"]

# What gets the rest: with a limit on time, and again when it's held up
COPY tools/common/downloads.py /opt/downloads.py

# Node, the same as on GitHub
COPY tools/build/set.up.json /tmp/set.up.json
RUN version=v$(python3 -c 'import json; print(json.load(open("/tmp/set.up.json"))["Node"])') \
 && file="node-$version-linux-x64.tar.xz" \
 && cd /tmp \
 && python3 /opt/downloads.py curl -fsSLO "https://nodejs.org/dist/$version/$file" \
 && python3 /opt/downloads.py curl -fsSL "https://nodejs.org/dist/$version/SHASUMS256.txt" | grep " $file\$" | sha256sum -c - \
 && tar -xJf "$file" -C /usr/local --strip-components=1 --no-same-owner \
 && rm -f "$file"

# Python's packages for the tests
COPY tests/helpers/requirements.txt /tmp/requirements.txt
RUN python3 -m venv /opt/python \
 && python3 /opt/downloads.py /opt/python/bin/pip install -q --no-deps --no-cache-dir -r /tmp/requirements.txt

# Whoever works in it isn't the administrator, and has these folders
RUN useradd --home-dir /work --create-home --shell /bin/bash worker \
 && mkdir /opt/android \
 && chown worker:worker /opt/android
USER worker
WORKDIR /work/sources/study.pane
ENV ANDROID_HOME=/opt/android \
    PANE_AWAY=/work/away \
    PATH=/opt/python/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    PYTHONUTF8=1

# Android's build tools and platform, and the program with Android Lint, from Google's own list. Its
# license is the one with this fingerprint, which was read and accepted. With another text this stops
# until somebody has read that. Not by sdkmanager: it gets one more program, which reports to Google
COPY --chown=worker:worker tools/build/build_app.py tools/build/
ADD --chown=worker:worker https://dl.google.com/android/repository/repository2-3.xml /tmp/android.xml
RUN python - <<'END'
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

sys.path.insert(0, '/opt')
import downloads

ACCEPTED = '24333f8a63b6825ea9c5514f83c2829b004d1fee'
sdk = Path(os.environ['ANDROID_HOME'])
every = ET.parse('/tmp/android.xml').getroot()
licenses = {
    its.get('id'): re.sub(  # laid out as Google's own tools do before they take its fingerprint
        r'(?<!\n)\n(?!\n)', ' ', re.sub(r'(?<=\s)[ \t]*', '', its.text)
    ).strip()
    for its in every.iter('license')
}
builder = Path('tools/build/build_app.py').read_text()
lint = json.loads(Path('/tmp/set.up.json').read_text())['Android Lint']
wanted = sorted(set(re.findall(r'(?:build-tools|platforms)/[a-z0-9.-]*[a-z0-9]', builder)))
for name in ('cmdline-tools/latest', *wanted):
    path = name.replace('/', ';').replace('latest', lint)
    its = [p for p in every.iter('remotePackage') if p.get('path') == path][-1]
    text = licenses[its.find('uses-license').get('ref')]
    if hashlib.sha1(text.encode()).hexdigest() != ACCEPTED:
        raise SystemExit(f"{path} has a license that nobody has accepted yet:\n{text}")
    file = next(a for a in its.iter('archive') if a.findtext('host-os') in (None, 'linux'))
    zipped, new = Path('/tmp/part.zip'), Path('/tmp/part')
    url = f'https://dl.google.com/android/repository/{file.findtext("complete/url")}'
    zipped.write_bytes(downloads.get(url))
    if hashlib.sha1(zipped.read_bytes()).hexdigest() != file.findtext('complete/checksum'):
        raise SystemExit(f"{url} isn't the file that Google's list names")
    subprocess.run(['unzip', '-q', zipped, '-d', new], check=True)
    (sdk / name).parent.mkdir(exist_ok=True)
    subprocess.run(['mv', next(new.iterdir()), sdk / name], check=True)
    new.rmdir()
    zipped.unlink()
    print(name, url)
END

# The rest, by the lists and fingerprints of the scripts that use them. They're got with those scripts
COPY --chown=worker:worker package.json package-lock.json ./
COPY --chown=worker:worker tools/code.standards/standards.py tools/code.standards/standards.txt tools/code.standards/standards.lock.json tools/code.standards/
COPY --chown=worker:worker tools/common/ tools/common/
RUN python tools/code.standards/standards.py get && rm -rf ~/.npm ~/.cache
COPY --chown=worker:worker tools/build/build_pages.py tools/build/
COPY --chown=worker:worker apps/android/libs.txt apps/android/
# and nothing of the code stays: each task brings its own
RUN mkdir -p apps/shared/page apps/shared/rules && python tools/build/build_app.py --libs \
 && find . -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -r {} +
