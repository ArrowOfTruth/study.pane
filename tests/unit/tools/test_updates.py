"""Tests of tools/build/updates.py: what's newer, taking it, and leaving one out."""

import datetime as dt
import gzip
import hashlib
import io
import json
import os
import re
import shutil
import threading
import urllib.error
import urllib.request
from email.message import Message
from pathlib import Path
from typing import override
from unittest import mock

import updates
from standins import Case, Programs, Site

NPM = 'https://registry.npmjs.org'
RELEASES = 'https://api.github.com/repos'
LICENSE = 'You  may\nuse it.\n\nReally.'
PACKED = '<archive><complete><url>{}.zip</url></complete></archive><uses-license ref="x"/>'
LIST = f"""<list><license id="x">{LICENSE}</license>
<remotePackage path="build-tools;38.0.0">{PACKED.format('tools')}</remotePackage>
<remotePackage path="build-tools;39.0.0-rc1">{PACKED.format('early')}</remotePackage>
<remotePackage path="platforms;android-38">{PACKED.format('platform')}</remotePackage>
<remotePackage path="cmdline-tools;24.0">{PACKED.format('lint')}</remotePackage></list>"""
AGREED = hashlib.sha1(b'You may use it.\n\nReally.', usedforsecurity=False).hexdigest()


NOW = dt.datetime(2026, 12, 29, 12, tzinfo=dt.UTC)
OLD, NEW = '2026-12-01T00:00:00Z', '2026-12-29T00:00:00Z'  # long ago, and today
HTTP = '%a, %d %b %Y %H:%M:%S GMT'


def ago(**how_long: float) -> dt.datetime:
    """Return a time before NOW."""
    return NOW - dt.timedelta(**how_long)


class Said(io.BytesIO):
    """An answer with nothing in it, but what's said about it."""

    def __init__(self, headers: Message) -> None:
        """Set what's said."""
        super().__init__()
        self.headers = headers


class Dated(Site):
    """A made-up internet that says since when each file is there: long ago, unless it's named."""

    def __init__(self, has: dict[str, str | bytes | OSError]) -> None:
        """Set what's there."""
        super().__init__(has)
        self.days: dict[str, dt.datetime | None] = {}

    @override
    def urlopen(self, what: str | urllib.request.Request, **more: object) -> io.BytesIO:
        """Give what's there, or only what's said about it."""
        if not isinstance(what, urllib.request.Request) or what.get_method() != 'HEAD':
            return super().urlopen(what, **more)
        self.asked.append(what)
        day = self.days.get(what.full_url, ago(days=30))
        said = Message()
        if what.full_url == updates.MAVEN:
            said['Date'] = NOW.strftime(HTTP)
        elif day is not None:
            said['Last-Modified'] = day.strftime(HTTP)
        return Said(said)


def npm(**versions: str) -> str:
    """Return what npm says of a package: {version: since when}, with _ for each dot."""
    its = {v.strip('_').replace('_', '.'): day for v, day in versions.items()}
    return json.dumps({'versions': {v: {} for v in its}, 'time': its})


def variant(kind: str, needs: tuple[str, ...] = (), **more: object) -> dict[str, object]:
    """Return one kind of a library, as its .module says it."""
    return {
        'attributes': {
            'org.gradle.category': 'library',
            'org.gradle.usage': 'java-runtime',
            'org.jetbrains.kotlin.platform.type': kind,
        },
        'dependencies': [
            {'group': g, 'module': a, 'version': {'requires': v}}
            for g, a, v in (x.split(':') for x in needs)
        ],
        **more,
    }


class Asking(Case):
    """What happens when a site doesn't answer well."""

    def test_a_dropped_connection_is_tried_again_three_times(self) -> None:
        """A dropped connection is tried again three times."""
        site, waits = Site({'https://x/': OSError('gone')}), list[int]()
        self.instead(urllib.request, urlopen=site.urlopen)
        self.instead(updates.downloads, sleep=waits.append)
        with self.assertRaises(OSError):
            updates.get('https://x/')
        self.assertEqual((len(site.asked), waits), (4, [10, 20, 45]))

    def test_the_token_goes_to_github_and_nowhere_else(self) -> None:
        """The token goes to GitHub and nowhere else."""
        site = Site({'https://api.github.com/a': 'one', 'https://x/': 'two'})
        self.instead(urllib.request, urlopen=site.urlopen)
        self.enterContext(mock.patch.dict(os.environ, {'GH_TOKEN': 'made-up'}))
        updates.get('https://api.github.com/a')
        updates.get('https://x/')
        self.assertEqual(
            [x.get_header('Authorization') for x in site.asked], ['Bearer made-up', None]
        )


class Libraries(Case):
    """What a library needs, from what Google's and Maven's own places say."""

    @override
    def setUp(self) -> None:
        super().setUp()
        updates.module.cache_clear()
        updates.raw.cache_clear()

    def there(self, has: dict[str, str | bytes | OSError]) -> None:
        """Have these files at Maven's."""
        site = Site({updates.MAVEN + k: v for k, v in has.items()})
        self.instead(urllib.request, urlopen=site.urlopen)

    def test_the_android_kind_goes_before_the_others(self) -> None:
        """The android kind goes before the others."""
        its = [
            variant('jvm', files=[{'url': 'a.jar'}]),
            variant('androidJvm', ('g:b:2',), files=[{'url': 'a.aar'}]),
            variant('js'),
        ]
        self.there({'g/a/1/a-1.module': json.dumps({'variants': its})})
        self.assertEqual(updates.module('g', 'a', '1'), ([('g', 'b', '2')], [], 'aar'))

    def test_a_list_of_versions_has_no_file(self) -> None:
        """A list of versions has no file."""
        its = variant('jvm', dependencyConstraints=[{'group': 'g', 'module': 'b'}])
        its['attributes'] = {'org.gradle.category': 'platform'}
        self.there({'g/a/1/a-1.module': json.dumps({'variants': [its]})})
        self.assertEqual(updates.module('g', 'a', '1'), ([], [('g', 'b', '')], None))

    def test_a_pointer_leads_to_the_other_one(self) -> None:
        """A pointer leads to the other one."""
        far = {'group': 'g', 'module': 'a-android', 'version': '1'}
        its = variant('androidJvm', **{'available-at': far})
        self.there({'g/a/1/a-1.module': json.dumps({'variants': [its]})})
        self.assertEqual(updates.module('g', 'a', '1'), ([('g', 'a-android', '1')], [], None))

    def test_without_a_kind_for_this_its_pom_counts(self) -> None:
        """Without a kind for this its pom counts."""
        self.there(
            {
                'g/a/1/a-1.module': json.dumps({'variants': [variant('js')]}),
                'g/a/1/a-1.pom': '<project><packaging>aar</packaging></project>',
            }
        )
        self.assertEqual(updates.module('g', 'a', '1'), ([], [], 'aar'))

    def test_a_pom_takes_versions_from_its_parent_and_from_a_list(self) -> None:
        """A pom takes versions from its parent and from a list."""
        parent = (
            '<parent><groupId>g</groupId><artifactId>p</artifactId><version>1</version></parent>'
        )
        need = '<dependency><groupId>g</groupId><artifactId>{}</artifactId>{}</dependency>'
        listed = '<dependencyManagement><dependencies>{}</dependencies></dependencyManagement>'
        self.there(
            {
                'g/a/1/a-1.pom': '<project xmlns="x">'
                + parent
                + '<dependencies>'
                + need.format('b', '')
                + need.format('c', '')
                + need.format('d', '<scope>test</scope>')
                + need.format('e', '<optional>true</optional>')
                + '</dependencies></project>',
                'g/p/1/p-1.pom': '<project><properties><v>3</v><none/></properties>'
                + listed.format(
                    need.format('b', '<version>${v}</version>')
                    + need.format('list', '<version>5</version><scope>import</scope>')
                )
                + '</project>',
                'g/list/5/list-5.pom': '<project><packaging>pom</packaging>'
                + listed.format(need.format('c', '<version>[4,5)</version>'))
                + '</project>',
            }
        )
        self.assertEqual(updates.pom('g', 'a', '1')[0], [('g', 'b', '3'), ('g', 'c', '4')])
        self.assertEqual(updates.pom('g', 'list', '5'), ([], [('g', 'c', '[4,5)')], None))

    def test_a_site_with_a_fault_stops_it(self) -> None:
        """A site with a fault stops it."""
        self.there({'g/a/1/a-1.module': urllib.error.HTTPError('x', 401, 'no', Message(), None)})
        with self.assertRaises(urllib.error.HTTPError):
            updates.module('g', 'a', '1')

    def test_a_version_that_only_a_list_gives(self) -> None:
        """A version that only a list gives."""
        books: dict[str, updates.Needs] = {
            'app': ([('g', 'list', '1'), ('g', 'x', '1')], [], 'aar'),
            'x': ([('g', 'b', '')], [], None),
            'list': ([], [('g', 'b', '2')], None),
            'b': ([], [], 'jar'),
        }
        found = updates.resolve({('g', 'app'): '1'}, lambda _, a, _v: books[a])
        self.assertEqual(found, {('g', 'app'): ('1', 'aar'), ('g', 'b'): ('2', 'jar')})
        books['list'] = ([], [], None)
        with self.assertRaisesRegex(ValueError, 'which version of g:b'):
            updates.resolve({('g', 'app'): '1'}, lambda _, a, _v: books[a])

    def test_the_list_is_written_with_fingerprints(self) -> None:
        """The list is written with fingerprints."""
        self.there({'g/a/1/a-1.jar': b'its file'})
        file = self.put('libs.txt', '# what this is\nold:old:1 jar 0\n')
        self.instead(updates, LIBS=file, resolve=lambda _: {('g', 'a'): ('1', 'jar')})
        updates.write_libs({('g', 'a'): '1'})
        self.assertEqual(
            file.read_text(),
            f'# what this is\ng:a:1 jar {hashlib.sha256(b"its file").hexdigest()}\n',
        )

    def test_a_new_fingerprint_is_never_made_from_the_copy(self) -> None:
        """It's made of what the maker's own server has, or not at all. A list can come from it."""
        self.instead(updates.downloads, refusing=threading.Event(), sleep=lambda _: None)
        copy = updates.downloads.MIRROR
        site = Site(
            {
                updates.MAVEN + 'g/a/1/a-1.jar': OSError('refused'),
                copy + 'g/a/1/a-1.jar': b'its file',
                updates.MAVEN + 'g/a/maven-metadata.xml': OSError('refused'),
                copy + 'g/a/maven-metadata.xml': b'<version>2</version>',
            }
        )
        self.instead(urllib.request, urlopen=site.urlopen)
        file = self.put('libs.txt', 'old:old:1 jar 0\n')
        self.instead(updates, LIBS=file, resolve=lambda _: {('g', 'a'): ('1', 'jar')})
        with self.assertRaises(OSError):
            updates.write_libs({('g', 'a'): '1'})
        self.assertEqual(file.read_text(), 'old:old:1 jar 0\n')
        self.assertNotIn(copy + 'g/a/1/a-1.jar', [x.full_url for x in site.asked])
        self.assertEqual(updates.get(updates.MAVEN + 'g/a/maven-metadata.xml')[:9], b'<version>')

    def test_one_that_is_left_out_without_another_is_a_fault(self) -> None:
        """One that is left out without another is a fault."""
        with self.assertRaisesRegex(ValueError, 'no other'):
            updates.newest('1.0', ['1.0'], {'1.0'})


class Newer(Case):
    """A made-up internet where some things are newer, and copies of the real lists."""

    ours: dict[str, str] = {  # noqa: RUF012 - nothing changes it
        'Java': '27.0.1+4',
        'Python': '3.15.3',
        'Node': '26.15.1',
        'Android Lint': '24.0',
    }
    site: Dated
    pip: dict[str, str]

    @override
    def setUp(self) -> None:
        super().setUp()
        flow = self.put('flow.yml', '- uses: actions/cache@v4\n- uses: actions/cache/save@v5\n')
        copies = {
            name: self.put(file.name, file.read_bytes())
            for name, file in (
                ('LIBS', updates.LIBS),
                ('BUILD', updates.BUILD),
                ('GET', updates.GET),
                ('CHECKERS_LOCK', updates.CHECKERS_LOCK),
            )
        }
        self.put('installer/package.json', '{"devDependencies": {"electron-builder": "1.0.0"}}')
        self.put('package.json', '{"devDependencies": {"c8": "1.0.0"}}')
        for remembered in (updates.today, updates.npm_all):
            remembered.cache_clear()
            self.addCleanup(remembered.cache_clear)
        self.instead(
            updates,
            PANE=self.folder,
            FLOWS=[flow],
            INSTALLER=self.folder / 'installer',
            CHECKERS=self.put('standards.txt', 'ruff==1.0\n'),
            HELD=self.folder / 'held.json',
            LET_IN=self.folder / 'let.in.json',
            SET_UP=self.put('set.up.json', json.dumps(self.ours)),
            NEEDS=self.put('needs.txt', '# what is needed\npillow==1.0\n'),
            SDK=self.folder / 'sdk',
            ON_GITHUB=False,
            **copies,
        )
        have = updates.in_use(updates.listed())
        lock = json.loads(copies['CHECKERS_LOCK'].read_text())
        self.site = Dated(
            {
                updates.LIST: LIST,
                f'{NPM}/-/package/electron/dist-tags': '{"latest": "999.0.0"}',
                f'{NPM}/-/package/electron-builder/dist-tags': '{"latest": "1.0.0"}',
                f'{NPM}/electron': npm(_998_0_0=OLD, _999_0_0=OLD),
                f'{NPM}/-/package/c8/dist-tags': '{"latest": "1.0.1"}',
                f'{NPM}/c8': npm(_1_0_0=OLD, _1_0_1=OLD, _1_0_2=OLD),
                f'{RELEASES}/actions/cache/releases?per_page=100': json.dumps(
                    [
                        {'tag_name': 'v7.0.0', 'published_at': OLD, 'prerelease': True},
                        *(
                            {'tag_name': f'v{v}', 'published_at': OLD}
                            for v in ('6.1.0', '6.0.0', '4.0.0')
                        ),
                    ]
                ),
                f'{RELEASES}/actions/python-versions/releases?per_page=100': json.dumps(
                    [
                        {'tag_name': '3.15.3-1', 'published_at': OLD},
                        {'tag_name': '3.15.4-2', 'published_at': NEW},
                    ]
                ),
                updates.PYTHON: json.dumps(
                    [
                        {'version': v, 'stable': 'a' not in v, 'release_url': f'x/tag/{v}-{n}'}
                        for v, n in (('3.16.0-alpha.3', 3), ('3.15.4', 2), ('3.15.3', 1))
                    ]
                ),
                updates.NODE: json.dumps(
                    [
                        {'version': 'v27.0.0-alpha.1', 'date': '2026-12-01', 'security': False},
                        {'version': 'v26.15.1', 'date': '2026-12-17', 'security': True},
                    ]
                ),
                updates.JAVA.format('27'): json.dumps(
                    [
                        {
                            'version_data': {'semver': '27.0.1+4'},
                            'binaries': [{'updated_at': OLD}],
                        },
                        {'version_data': {'semver': '27.0.2+1'}, 'binaries': []},
                    ]
                ),
                **{
                    f'{updates.place(*k)}maven-metadata.xml': f'<version>{v}</version>'
                    for k, v in have.items()
                },
                **{
                    its['url'].split('/{version}/')[0] + '/maven-metadata.xml': (
                        f'<version>{its["version"]}</version>'
                    )
                    if its['url'].startswith(updates.MAVEN)
                    else ''
                    for its in lock.values()
                },
                **{
                    f'{RELEASES}/{"/".join(its["url"].split("/")[3:5])}/releases?per_page=100': (
                        self.released(its['url'], {its['version']: OLD}, lock)
                    )
                    for its in lock.values()
                },
            }
        )
        self.instead(urllib.request, urlopen=self.site.urlopen)
        self.pip = {'ruff': '1.0', 'pillow': '1.0'}
        self.instead(updates, pip_finds=lambda _: self.pip)

    @staticmethod
    def released(url: str, versions: dict[str, str], lock: dict[str, dict[str, str]]) -> str:
        """Return what GitHub says of the releases with a checker's file, or its other one."""
        repo = url.split('/releases/', maxsplit=1)[0]
        files = [x['url'] for x in lock.values() if x['url'].startswith(repo)]
        return json.dumps(
            [
                {
                    'tag_name': f'v{v}',
                    'published_at': OLD,
                    'assets': [
                        {'name': f.format(version=v).rsplit('/', 1)[1], 'updated_at': day}
                        for f in files
                    ],
                }
                for v, day in versions.items()
            ]
            + [{'tag_name': 'v99.0', 'published_at': OLD, 'assets': []}, {'draft': True}]
        )


class Looking(Newer):
    """What's newer."""

    def test_it_says_what_is_newer(self) -> None:
        """It says what is newer."""
        new = {x[1]: x[3] for x in updates.report()}
        self.assertEqual(
            new,
            {
                'Electron': '999.0.0',
                'Android build tools': '38.0.0',
                'Android platform': '38',
                'actions/cache': '6',
                'c8': '1.0.1',
            },
        )
        self.assertIn('NEWER Electron: ', self.printed.getvalue())

    def test_what_could_not_be_looked_up_is_said(self) -> None:
        """What could not be looked up is said."""
        del self.site.has[f'{NPM}/-/package/c8/dist-tags']
        updates.report()
        self.assertIn('COULD NOT LOOK: c8: HTTPError', self.printed.getvalue())

    def test_nothing_newer(self) -> None:
        """Nothing newer."""
        self.instead(updates, versions=lambda _: updates.Found([('a', 'b', '1', '1')], [], [], []))
        self.assertEqual(updates.report(), [])
        self.assertIn('has been out for 3 days: 1 parts', self.printed.getvalue())

    def test_one_that_broke_something_is_left_out(self) -> None:
        """One that broke something is left out."""
        updates.hold('electron', '999.0.0', 'pages stay white')
        updates.hold('c8', '1.0.1', 'counts wrong')
        updates.hold('ruff', '1.0', 'stops')
        self.pip['ruff'] = '0.9'
        self.site.has[f'{NPM}/c8'] = npm(_1_0_0=OLD, _1_0_1=OLD)
        new = {x[1]: x[3] for x in updates.report()}
        self.assertNotIn('c8', new)
        self.assertEqual((new['ruff'], new['Electron']), ('0.9', '998.0.0'))
        self.assertIn(
            'Left out: c8 1.0.1, which broke this: counts wrong', self.printed.getvalue()
        )

    def test_a_license_that_nobody_agreed_to(self) -> None:
        """A license that nobody agreed to."""
        said = updates.agreed(['build-tools;38.0.0'])
        self.assertIn('a license to agree to first', said or '')
        self.put('sdk/licenses/x', AGREED)
        self.assertIsNone(updates.agreed(['build-tools;38.0.0']))


class Waiting(Newer):
    """A version is taken once it has been out for 3 days."""

    def chosen(self, *days: tuple[str, dt.datetime | None], now: str = '1.0') -> str:
        """Return which version is used, of these."""
        there = dict(days)
        its = updates.Part('', 'x', now, [now, *there], there.get)
        return updates.choose(its)[0]

    def test_one_day_is_too_short(self) -> None:
        """A version of one day waits, and says until when."""
        self.site.has[f'{NPM}/electron'] = npm(_999_0_0='2026-12-28T12:00:00Z')
        updates.report()
        said = self.printed.getvalue()
        self.assertNotIn('NEWER Electron', said)
        self.assertIn('WAITS Electron: 999.0.0, until 2026.12.31 12:00 UTC', said)

    def test_three_days_to_the_hour(self) -> None:
        """At 3 days it's taken, and a second before that it isn't."""
        self.assertEqual(self.chosen(('1.1', ago(days=3))), '1.1')
        self.assertEqual(self.chosen(('1.1', ago(days=3, seconds=-1))), '1.0')

    def test_the_newest_that_has_waited(self) -> None:
        """While the newest waits, the one before it is taken."""
        days = (('1.1', ago(days=9)), ('1.2', ago(days=4)), ('1.3', ago(days=1)))
        self.assertEqual(self.chosen(*days), '1.2')

    def test_one_without_a_day_waits(self) -> None:
        """Nobody guesses the day of a version that has none."""
        self.site.days['https://dl.google.com/android/repository/tools.zip'] = None
        new = {x[1] for x in updates.report()}
        self.assertNotIn('Android build tools', new)
        self.assertIn('WAITS Android build tools: 38.0.0. Nobody says', self.printed.getvalue())

    def test_a_wrong_clock_here_changes_nothing(self) -> None:
        """The time is the server's. A version from the future waits too."""
        self.instead(updates.downloads.time, time=lambda: 0.0)
        self.assertEqual(updates.today(), NOW)
        self.assertEqual(self.chosen(('1.1', NOW + dt.timedelta(days=400))), '1.0')

    def test_without_a_time_nothing_is_taken(self) -> None:
        """When no server says what time it is, everything stays."""
        self.instead(updates, said_time=lambda *_: None)
        self.assertEqual(updates.report(), [])
        self.assertIn('does not say what time it is', self.printed.getvalue())

    def test_what_is_in_use_stays_however_young(self) -> None:
        """A version never goes back by itself."""
        self.assertEqual(self.chosen(('0.9', ago(days=90)), now='1.0'), '1.0')

    def test_a_library_that_only_has_test_versions(self) -> None:
        """Test versions wait too, and none goes past a finished one that waits."""
        beta = '1.0.0-beta01'
        self.assertEqual(self.chosen(('1.0.0-beta02', ago(days=1)), now=beta), beta)
        self.assertEqual(self.chosen(('1.0.0-beta02', ago(days=4)), now=beta), '1.0.0-beta02')
        days = (
            ('1.0.0', ago(days=1)),
            ('1.0.0-rc01', ago(days=8)),
            ('1.1.0-alpha01', ago(days=8)),
        )
        self.assertEqual(self.chosen(*days, now=beta), '1.0.0-rc01')

    def test_one_that_was_taken_down(self) -> None:
        """One that was taken down is never taken, and it's said when it's in use."""
        lock = json.loads(updates.CHECKERS_LOCK.read_text())
        its = self.released(lock['ktfmt']['url'], {}, lock)
        self.site.has[f'{RELEASES}/facebook/ktfmt/releases?per_page=100'] = its
        gone = json.loads(npm(_1_0_0=OLD, _1_0_1=OLD))
        gone['versions']['1.0.1'] = {'deprecated': 'do not use it'}
        self.site.has[f'{NPM}/c8'] = json.dumps(gone)
        del gone['versions']['1.0.0']  # its day stays in npm's list
        new = {x[1] for x in updates.report()}
        self.assertFalse(new & {'ktfmt', 'c8'})
        self.assertIn('TAKEN AWAY ktfmt: ', self.printed.getvalue())

    def test_a_file_that_was_replaced_waits_again(self) -> None:
        """A checker's file on GitHub counts from when that file was put there."""
        lock = json.loads(updates.CHECKERS_LOCK.read_text())
        url, now = lock['ktfmt']['url'], lock['ktfmt']['version']
        its = self.released(url, {now: OLD, '98.0': NEW, '97.0': OLD}, lock)
        self.site.has[f'{RELEASES}/facebook/ktfmt/releases?per_page=100'] = its
        self.assertEqual({x[1]: x[3] for x in updates.report()}['ktfmt'], '97.0')

    def test_what_github_sets_up(self) -> None:
        """Java, Python, and Node wait too. Node's list has no hour, so its day counts whole."""
        nodes = json.loads(str(self.site.has[updates.NODE]))
        for version, day in (('v26.16.0', '2026-12-26'), ('v26.15.2', '2026-12-25')):
            nodes.append({'version': version, 'date': day, 'security': False})
        self.site.has[updates.NODE] = json.dumps(nodes)
        updates.latest('set up')
        self.assertEqual(updates.set_up(), {**self.ours, 'Node': '26.15.2'})
        self.assertIn('WAITS Python: 3.15.4', self.printed.getvalue())
        self.assertIn('WAITS Node: 26.16.0, until 2026.12.30 00:00', self.printed.getvalue())
        self.assertTrue(updates.finished('29.0.1+8.0.LTS'))

    def test_a_list_can_come_compressed(self) -> None:
        """A list can come compressed."""
        self.site.has['https://x/'] = gzip.compress(b'[1]')
        self.assertEqual(updates.answer('https://x/'), [1])


class Pip(Newer):
    """What comes from PyPI, where pip does the waiting."""

    @override
    def setUp(self) -> None:
        real = updates.pip_finds
        super().setUp()
        real.cache_clear()
        self.addCleanup(real.cache_clear)
        self.instead(updates, pip_finds=real)
        said = {'install': [{'metadata': {'name': n, 'version': '1.1'}} for n in ('ruff', 'A_b')]}
        self.programs = Programs(lambda _: 'a warning\n' + json.dumps(said))
        self.instead(updates.subprocess, run=self.programs.run)

    def test_a_pip_that_fails(self) -> None:
        """It says why, and nothing is taken."""
        self.programs.does = lambda _: 1
        with self.assertRaisesRegex(ValueError, 'it failed'):
            updates.getting('pip', 'x')

    def test_pip_is_told_to_wait(self) -> None:
        """Pip is told to wait, and to leave out what broke something, and is asked once."""
        updates.hold('ruff', '1.2', 'stops')
        updates.hold('ruff', '1.3', 'stops')
        updates.CHECKERS.write_text(f'ruff==1.0\n{updates.THEIRS}\na-b==1.0\n')
        new = {x[1]: x[3] for x in updates.report()}
        self.assertEqual((new['ruff'], new['a-b']), ('1.1', '1.1'))
        ran = self.programs.with_('--dry-run', 'ruff')
        self.assertEqual(len(ran), 1)
        self.assertIn('--uploaded-prior-to=2026-12-26T12:00:00Z', ran[0])
        self.assertEqual(ran[0][-1], 'ruff!=1.2,!=1.3')

    def test_what_is_in_use_does_not_go_back(self) -> None:
        """When pip finds an older one, the one in use stays."""
        updates.CHECKERS.write_text('ruff==1.5\n')
        self.assertNotIn('ruff', {x[1] for x in updates.report()})

    def test_one_that_is_let_in(self) -> None:
        """Pip doesn't find it yet, and it's taken all the same."""
        updates.let('ruff', '1.7', 'corrects a flaw', '"yes", 2026.12.29')
        self.assertEqual({x[1]: x[3] for x in updates.report()}['ruff'], '1.7')


class LettingIn(Newer):
    """Taking one version without the wait, with the human developer's yes."""

    def test_it_is_taken_at_once_and_the_yes_is_kept(self) -> None:
        """It's taken at once, and only that one."""
        young = npm(_998_0_0='2026-12-29T10:00:00Z', _999_0_0='2026-12-29T11:00:00Z')
        self.site.has[f'{NPM}/electron'] = young
        updates.let('Electron', '998.0.0', 'corrects a flaw', '"yes", 2026.12.29')
        self.assertEqual({x[1]: x[3] for x in updates.report()}['Electron'], '998.0.0')
        said = json.loads(updates.LET_IN.read_text())
        self.assertEqual(
            said,
            {'Electron': {'998.0.0': {'why': 'corrects a flaw', 'yes': '"yes", 2026.12.29'}}},
        )

    def test_one_after_what_its_maker_calls_the_latest(self) -> None:
        """A correction in another line of versions can be let in too."""
        self.site.has[f'{NPM}/electron-builder'] = npm(_1_0_0=OLD, _1_0_1=NEW)
        self.assertNotIn('electron-builder', {x[1] for x in updates.report()})
        updates.let('electron-builder', '1.0.1', 'corrects a flaw', '"yes", 2026.12.29')
        self.assertEqual({x[1]: x[3] for x in updates.report()}['electron-builder'], '1.0.1')

    def test_what_is_refused(self) -> None:
        """Without a why or a yes, for something else, or for one that broke something."""
        updates.hold('Electron', '999.0.0', 'pages stay white')
        for says, name, version, why, yes in (
            ("isn't something", 'electorn', '1', 'why', 'yes'),
            ('Say why', 'Electron', '1', ' ', 'yes'),
            ('Say why', 'Electron', '1', 'why', ''),
            ('is left out', 'electron', '999.0.0', 'why', 'yes'),
        ):
            self.put('package.json', '{"devDependencies": {"electron": "1.0.0"}}')
            self.stops(says, updates.let, name, version, why, yes)
        self.assertFalse(updates.LET_IN.exists())


class Flaws(Newer):
    """Which known security flaws there are in what's used."""

    said: dict[str, list[dict[str, object]]]

    @override
    def setUp(self) -> None:
        super().setUp()
        self.said, real = {}, updates.answer
        self.put(
            'package-lock.json',
            '{"packages": {"": {}, "node_modules/a/node_modules/tar": {"version": "7.5.0"}}}',
        )

        def answer(url: str) -> object:
            if '/advisories?' not in url:
                return real(url)
            return [
                a
                for name, its in self.said.items()
                if f'{name}%40' in url and 'reviewed' in url
                for a in its
            ]

        self.instead(updates, answer=answer)

    def flaw(self, name: str, *ranges: tuple[str, str | None], **more: object) -> None:
        """Make up a flaw of a package: where it is, and which version corrects it."""
        self.said.setdefault(name, []).append(
            {
                'severity': 'medium',
                'html_url': 'https://x/1',
                'withdrawn_at': None,
                'vulnerabilities': [
                    {
                        'package': {'name': name},
                        'vulnerable_version_range': where,
                        'first_patched_version': then,
                    }
                    for where, then in ranges
                ],
                **more,
            }
        )

    def test_none(self) -> None:
        """None."""
        self.assertEqual(updates.say_flaws(), 0)
        self.assertIn('No known security flaw', self.printed.getvalue())

    def test_one_that_a_part_of_a_part_has(self) -> None:
        """One that a part of a part has, with the worst, and what corrects them all."""
        self.flaw('tar', ('>= 5.0.0, < 6.0.0', '6.0.0'), ('>= 7.0.0, < 7.5.2', '7.5.2'))
        self.flaw('tar', ('<= 7.5.9', '7.5.10'), severity='high', html_url='https://x/2')
        self.flaw('tar', ('> 7.0.0', None), severity='low')
        self.flaw('tar', ('= 7.5.0', '9.0.0'), withdrawn_at=OLD)
        self.flaw('pillow', ('<= 1.0', None))
        self.flaw('ruff', ('< 1.1', '1.1'))
        self.assertEqual(updates.say_flaws(), 3)
        said = self.printed.getvalue()
        self.assertIn(
            'SECURITY tar 7.5.0: 3 known, the last of them corrected in 7.5.10, '
            '1 not corrected yet. The worst: high, https://x/2',
            said,
        )
        self.assertIn('SECURITY pillow 1.0: 1 known, 1 not corrected yet', said)
        self.assertIn('ruff 1.0: 1 known, the last of them corrected in 1.1. The', said)

    def test_a_full_answer_is_asked_in_halves(self) -> None:
        """An answer can only have 100, so then fewer parts are asked for at a time."""
        for _ in range(60):
            self.flaw('a', ('< 2', '2'))
            self.flaw('b', ('< 2', '2'))
        real = updates.answer
        self.instead(updates, answer=lambda url: real(url)[:100])
        found = updates.listed_flaws('npm', {'a': {'1'}, 'b': {'1'}})
        self.assertEqual({k: len(v) for k, v in found.items()}, {('a', '1'): 60, ('b', '1'): 60})

    def test_node_says_it_itself(self) -> None:
        """Node's own list says which versions correct a flaw."""
        self.site.has[updates.NODE] = json.dumps(
            [
                {'version': 'v26.16.0', 'date': '2026-12-29', 'security': True},
                {'version': 'v26.15.1', 'date': '2026-12-17', 'security': True},
            ]
        )
        self.assertEqual(updates.say_flaws(), 1)
        self.assertIn('Node 26.15.1: 26.16.0 corrects one', self.printed.getvalue())

    def test_when_it_cannot_be_looked_up(self) -> None:
        """That's said, and isn't taken for none."""
        self.site.has[updates.NODE] = OSError('gone')
        self.assertEqual(updates.say_flaws(), -1)
        self.assertIn('COULD NOT LOOK for security flaws', self.printed.getvalue())


class Started(Newer):
    """Made-up programs, for what starts some."""

    programs: Programs

    @override
    def setUp(self) -> None:
        super().setUp()

        def does(words: list[str]) -> str:
            if 'install' in words and '--prefix' in words:
                at = Path(words[words.index('--prefix') + 1]) / 'package-lock.json'
                at.write_text(json.dumps({'packages': self.npm_makes(words)}))
            return ''

        self.programs = Programs(does)
        self.instead(updates.subprocess, run=self.programs.run)
        self.put('node/node_modules/npm/bin/npm-cli.js')
        self.instead(updates.shutil, which=lambda _: str(self.put('node/node.exe')))
        self.put('sdk/licenses/x', AGREED)

    def npm_makes(self, _: list[str]) -> dict[str, dict[str, object]]:
        """Return the parts that npm lists."""
        return {
            'node_modules/c8': {'version': '1.0.1', 'funding': 'x', 'deprecated': 'y'},
        }


class Taking(Started):
    """Taking what's newer, with made-up programs."""

    def test_everything_newer_is_taken(self) -> None:
        """Everything newer is taken."""
        self.put('sdk/build-tools/38.0.0/x')
        self.put('sdk/platforms/android-38/x')
        self.put('program/version')
        self.instead(updates, PROGRAM=self.folder / 'program')
        updates.latest()
        self.assertNotIn('STAYS AS IT WAS', self.printed.getvalue())
        self.assertIn("\nVERSION = '999.0.0'", updates.GET.read_text(encoding='utf-8'))
        self.assertIn('build-tools/38.0.0', updates.BUILD.read_text(encoding='utf-8'))
        self.assertIn('platforms/android-38', updates.BUILD.read_text(encoding='utf-8'))
        self.assertEqual(
            updates.FLOWS[0].read_text(),
            '- uses: actions/cache@v6\n- uses: actions/cache/save@v6\n',
        )
        node = json.loads((self.folder / 'package.json').read_text())
        self.assertEqual(node, {'devDependencies': {'c8': '1.0.1'}})
        lock = json.loads((self.folder / 'package-lock.json').read_text())
        self.assertEqual(lock, {'packages': {'node_modules/c8': {'version': '1.0.1'}}})
        self.assertTrue(self.programs.with_('get_program.py'))
        self.assertTrue(self.programs.with_('sdk', 'install', 'build-tools/38.0.0'))

    def test_on_github_nothing_is_installed(self) -> None:
        """On GitHub nothing is installed."""
        self.instead(updates, ON_GITHUB=True)
        updates.latest()
        self.assertFalse(self.programs.with_('sdk', 'install'))
        self.assertIn('build-tools/38.0.0', updates.BUILD.read_text(encoding='utf-8'))
        self.assertIn('cache@v4', updates.FLOWS[0].read_text(), "a run can't change its own steps")

    def test_what_cannot_be_had_stays_as_it_was(self) -> None:
        """What cannot be had stays as it was."""
        self.instead(updates, PROGRAM=self.folder / 'no.program')
        updates.latest()
        self.assertIn('STAYS AS IT WAS, tools: ', self.printed.getvalue())
        self.assertNotIn('build-tools/38.0.0', updates.BUILD.read_text(encoding='utf-8'))
        self.assertFalse(self.programs.with_('get_program.py'))
        (self.folder / 'sdk/licenses/x').unlink()
        updates.latest()
        self.assertIn('a license to agree to first', self.printed.getvalue())

    def test_the_other_parts(self) -> None:
        """The other parts."""
        updates.installer([('installer', 'electron-builder', '1.0.0', '2.0.0')])
        self.assertEqual(self.programs.ran[-1][-2:], ['lock', '2.0.0'])
        self.pip = {'ruff': '2.0', 'new-one': '3'}
        updates.python_checkers([('checkers from PyPI', 'ruff', '1.0', '2.0')])
        theirs = f'{updates.THEIRS}\nnew-one==3\n'
        self.assertEqual(updates.CHECKERS.read_text(), f'ruff==2.0\n{theirs}')
        updates.python_checkers([('needs of the tests', 'pillow', '1.0', '2.0')])
        self.assertIn('# what is needed\npillow==2.0\n', updates.NEEDS.read_text())
        url = json.loads(updates.CHECKERS_LOCK.read_text())['ktfmt']['url']
        self.site.has[url.format(version='9.9')] = b'newer'
        updates.other_checkers([('checkers', 'ktfmt', '0', '9.9')])
        its = json.loads(updates.CHECKERS_LOCK.read_text())['ktfmt']
        self.assertEqual(
            (its['version'], its['sha256']), ('9.9', hashlib.sha256(b'newer').hexdigest())
        )
        took: list[dict[tuple[str, str], str]] = []
        self.instead(updates, write_libs=took.append)
        updates.libraries([('libraries', 'androidx.pdf:pdf-ink', '1', '99')])
        self.assertEqual(took[0]['androidx.pdf', 'pdf-ink'], '99')

    def test_a_program_that_fails_says_why(self) -> None:
        """A program that fails says why."""
        self.programs.does = lambda _: 3
        with self.assertRaisesRegex(ValueError, 'it failed'):
            updates.run('x')


class Locking(Started):
    """What npm's list of every part gets."""

    makes: list[dict[str, dict[str, object]]]

    @override
    def npm_makes(self, _: list[str]) -> dict[str, dict[str, object]]:
        """Return the parts that npm lists, one answer after the other, and then the last."""
        return self.makes.pop(0) if len(self.makes) > 1 else self.makes[0]

    def lock(self, *makes: dict[str, dict[str, object]], had: str = '{}') -> dict[str, object]:
        """Make the list, when npm says these, and this was there."""
        self.makes = list(makes)
        old = self.put('package-lock.json', f'{{"packages": {had}}}')
        parts = updates.npm_lock('{"devDependencies": {"c8": "1.0.1"}}', old)['packages']
        return {name.removeprefix('node_modules/'): p['version'] for name, p in parts.items()}

    def test_npm_is_told_to_wait(self) -> None:
        """Npm is told to wait, but not with what was chosen already."""
        self.lock({'node_modules/c8': {'version': '1.0.1'}})
        ran = self.programs.ran[-1]
        self.assertIn('--before=2026-12-26T12:00:00Z', ran)
        self.assertIn('--min-release-age-exclude=c8', ran)

    def test_a_young_part_that_npm_took_anyway_is_refused(self) -> None:
        """A young part that npm took anyway is refused, unless it's let in, or was there."""
        self.site.has[f'{NPM}/deep'] = npm(_2_0_0=NEW)
        its: dict[str, dict[str, object]] = {'node_modules/deep': {'version': '2.0.0'}}
        with self.assertRaisesRegex(ValueError, 'deep 2.0.0'):
            self.lock(its)
        self.assertEqual(self.lock(its, had=json.dumps(its)), {'deep': '2.0.0'})
        self.put('let.in.json', '{"deep": {"2.0.0": {"why": "x", "yes": "y"}}}')
        self.assertEqual(self.lock(its), {'deep': '2.0.0'})

    def test_a_part_in_use_does_not_go_back(self) -> None:
        """When npm goes back with one, it's asked again without the wait for that one."""
        had = '{"node_modules/deep": {"version": "2.0.0"}}'
        got = self.lock(
            {'node_modules/deep': {'version': '1.0.0'}},
            {'node_modules/deep': {'version': '2.0.0'}},
            had=had,
        )
        self.assertEqual(got, {'deep': '2.0.0'})
        self.assertIn('--min-release-age-exclude=deep', self.programs.ran[-1])

    def test_a_part_that_npm_left_out_is_asked_for(self) -> None:
        """Npm says nothing when the program for a kind of computer is too young."""
        self.site.has |= {f'{NPM}/c8-{x}': npm(_1_0_1=NEW) for x in ('win', 'linux')}
        c8: dict[str, object] = {
            'version': '1.0.1',
            'optionalDependencies': {'c8-win': '1.0.1', 'other': 'npm:c8-linux@1.0.1'},
        }
        whole: dict[str, dict[str, object]] = {
            'node_modules/c8': c8,
            'node_modules/c8-win': {'version': '1.0.1'},
            'node_modules/other': {'version': '1.0.1', 'name': 'c8-linux'},
        }
        with self.assertRaisesRegex(ValueError, "hasn't been out 3 days"):
            self.lock({'node_modules/c8': c8}, whole)
        self.put('let.in.json', '{"c8": {"1.0.1": {"why": "x", "yes": "y"}}}')
        got = self.lock({'node_modules/c8': c8}, whole)
        self.assertEqual(got, {'c8': '1.0.1', 'c8-win': '1.0.1', 'other': '1.0.1'})

    def test_npm_is_the_one_beside_node(self) -> None:
        """Npm is the one beside Node, on Linux too."""
        shutil.rmtree(self.folder / 'node/node_modules')
        with self.assertRaisesRegex(ValueError, 'no npm beside it'):
            updates.npm_program()
        file = self.put('lib/node_modules/npm/bin/npm-cli.js')
        self.assertEqual(Path(updates.npm_program()[1]), file.resolve())


class Raising(Started):
    """The parts that npm is told to raise, since the tool that uses them asks for older ones."""

    asks = '{"devDependencies": {"electron-builder": "1.0.0"}, "overrides": {"tar": ">=8.0.1"}}'

    @override
    def setUp(self) -> None:
        super().setUp()
        self.put('installer/package.json', self.asks)
        self.builder('^7.5.7')
        self.site.has |= {
            f'{NPM}/-/package/tar/dist-tags': '{"latest": "8.2.0"}',
            f'{NPM}/tar': npm(_8_0_1=OLD, _8_1_0=OLD, _8_2_0=NEW),
        }

    def builder(self, which: str, tar: str = '8.0.1') -> None:
        """Have an electron-builder that asks for this tar, with that one in use."""
        parts = {
            'node_modules/electron-builder': {'version': '1.0.0', 'dependencies': {'tar': which}},
            'node_modules/tar': {'version': tar},
        }
        self.put('installer/package-lock.json', json.dumps({'packages': parts}))

    def test_it_goes_up_by_itself_and_waits(self) -> None:
        """With no newer electron-builder, it's raised to the newest that has been out 3 days."""
        updates.latest()
        said = self.printed.getvalue()
        self.assertIn('NEWER tar: 8.0.1 -> 8.1.0', said)
        self.assertIn('WAITS tar: 8.2.0, until 2027.01.01 00:00 UTC', said)
        self.assertNotIn('NOT NEEDED', said)
        self.assertEqual(self.programs.with_('lock')[0][-2:], ['lock', '1.0.0'])

    def test_one_that_is_young_is_refused(self) -> None:
        """Npm's list with a raised part that's too young isn't taken, unless it was let in."""
        self.instead(self, npm_makes=lambda _: {'node_modules/tar': {'version': '8.2.0'}})
        old = self.folder / 'installer/package-lock.json'
        with self.assertRaisesRegex(ValueError, 'tar 8.2.0'):
            updates.npm_lock(self.asks, old)
        self.assertIn('--before=2026-12-26T12:00:00Z', self.programs.ran[-1])
        updates.let('tar', '8.2.0', 'corrects a flaw', '"yes", 2026.12.29')
        its = updates.npm_lock(self.asks, old)
        self.assertEqual(its, {'packages': {'node_modules/tar': {'version': '8.2.0'}}})

    def test_one_that_broke_something(self) -> None:
        """Npm is told to leave it out. The file itself stays as it is."""
        for v in ('8.2.0', '8.1.0', '7.0.0'):
            updates.hold('tar', v, 'stops')
        told = json.loads(updates.without_held(self.asks))
        self.assertEqual(told['overrides'], {'tar': '>=8.0.1 <8.1.0 || >8.1.0 <8.2.0 || >8.2.0'})
        self.assertEqual(updates.report('installer'), [])
        self.builder('^7.5.7', '8.1.0')
        now = [('installer', 'tar', '8.1.0', '8.0.1')]
        self.assertEqual(updates.report('installer'), now, 'it goes back')

    def test_what_is_raised_is_no_checker_of_ours(self) -> None:
        """A raised part gets no line of its own among what we ask for."""
        file = self.put('package.json', '{"devDependencies": {"c8": "1.0.0"}}')
        updates.npm_checkers([('checkers from npm', 'glob', '15.0.5', '15.0.17')])
        self.assertEqual(json.loads(file.read_text()), {'devDependencies': {'c8': '1.0.0'}})

    def test_what_is_in_the_pane_is_kept_the_newest_too(self) -> None:
        """One under dependencies goes up like the checkers, and stays where it is."""
        its = {'dependencies': {'koffi': '1.0.0'}, 'devDependencies': {'c8': '1.0.0'}}
        file = self.put('package.json', json.dumps(its))
        self.assertIn(('checkers from npm', 'koffi', '1.0.0'), updates.checkers())
        updates.npm_checkers([('checkers from npm', 'koffi', '1.0.0', '1.0.1')])
        its['dependencies']['koffi'] = '1.0.1'
        self.assertEqual(json.loads(file.read_text()), its)

    def test_it_is_said_when_a_line_can_come_out(self) -> None:
        """Once electron-builder asks for a corrected version itself."""
        for which in ('^8.0.0', '^9.0.0', '~8.0.0', '>=7', '8.0.1', '^7.0.0 || ^8.0.0'):
            self.builder(which)
            self.assertEqual(updates.needless('installer'), ['tar'], which)
        for which in ('^7.5.7', '~7.9.0', '7', '7.5.7', '*', 'next', '^0.5.0'):
            self.builder(which)
            self.assertEqual(updates.needless('installer'), [], which)
        self.assertFalse(updates.reaches('^0.5.0', '0.7.1'))
        self.builder('^8.0.1')
        updates.report('installer')
        self.assertIn(
            'NOT NEEDED ANYMORE: tar in the overrides of installer/package.json',
            self.printed.getvalue(),
        )

    def test_one_for_only_some(self) -> None:
        """A line for ~7.7.3 is about those that ask for a 7, and not for a 5."""
        self.put(
            'installer/package.json',
            '{"devDependencies": {}, "overrides": {"tar@~7.7.3": ">=8.0.1"}}',
        )
        self.builder('^7.5.7')
        self.assertEqual(updates.needless('installer'), [])
        self.builder('^5.0.0')
        self.assertEqual(updates.needless('installer'), ['tar@~7.7.3'])


class Raised(Case):
    """The real lists."""

    def test_every_raised_part_is_corrected(self) -> None:
        """Each line says from when on, with no version fixed, and the lists have at least that."""
        for kind in (updates.INSTALLS, updates.CHECKS):
            asks = updates.of_npm(kind)[0].read_text(encoding='utf-8')
            there = dict(updates.raised(kind))
            for name, range_ in json.loads(asks)['overrides'].items():
                self.assertRegex(range_, r'^>=[\d.]+$', name)
            for name, _, corrected in updates.overridden(asks).values():
                now = updates.order(there[name])
                self.assertGreaterEqual(now, updates.order(corrected), name)


class Commands(Case):
    """What each command does."""

    def test_each(self) -> None:
        """Each."""
        did: list[object] = []
        self.instead(
            updates,
            latest=lambda *a: did.append(('latest', *a)),
            report=lambda: did.append('report'),
            say_flaws=lambda: did.append('flaws') or len(did) % 2,
            hold=lambda *a: did.append(a),
            let=lambda *a: did.append(a),
            test=lambda: did.append('test'),
            SET_UP=self.put('set.up.json', '{"Java": "27", "Android Lint": "24.0"}'),
        )
        for command in (
            ['latest'],
            ['set-up'],
            ['hold', 'x', '1', 'why'],
            ['let-in', 'x', '1', 'why', 'yes'],
            [],
            ['test'],
            ['names'],
        ):
            updates.main(command)
        self.assertEqual(
            did,
            [
                ('latest',),
                ('latest', 'set up'),
                ('x', '1', 'why'),
                ('x', '1', 'why', 'yes'),
                'report',
                'flaws',
                'test',
            ],
        )
        self.assertEqual(self.printed.getvalue(), 'java=27\nlint=24.0\n')
        self.stops('0', updates.main, ['flaws'])
        self.stops('1', updates.main, ['flaws'])
        self.stops('python tools/build/updates.py', updates.main, ['what'])

    def test_a_fault_in_its_own_cases_is_said(self) -> None:
        """A fault in its own cases is said."""
        self.instead(updates, trials=lambda: ('one', 'other'), FLOWS=[])
        self.stops('1', updates.test)
        self.assertTrue(re.search("'one', not 'other'", self.printed.getvalue()))
        self.assertIn('GitHub works libs.txt out again', self.printed.getvalue())

    def test_its_own_cases_need_no_internet(self) -> None:
        """Its own cases need no internet."""
        site = Site({})
        self.instead(urllib.request, urlopen=site.urlopen)
        self.stops('0', updates.test)
        self.assertEqual(site.asked, [])

    def test_the_list_is_worked_out_again(self) -> None:
        """The list is worked out again."""
        its = {('g', 'a'): ('1', 'aar'), ('g', 'b'): ('2', 'jar')}
        self.instead(updates, ROOTS=('g:a',), resolve=lambda _: its)
        self.instead(updates, LIBS=self.put('libs.txt', 'g:a:1 aar 0\ng:b:2 jar 0\n'))
        self.stops('0', updates.main, ['libs'])
        self.assertIn('the same: 2 parts', self.printed.getvalue())
        for wrong in ('g:b:1 jar 0', 'g:b:2 aar 0', '', 'g:b:2 jar 0\ng:c:1 jar 0'):
            self.put('libs.txt', f'g:a:1 aar 0\n{wrong}\n')
            self.stops('1', updates.main, ['libs'])
        said = self.printed.getvalue()
        self.assertIn("g:b: libs.txt has ('1', 'jar'), worked out ('2', 'jar')", said)
        self.assertIn("g:c: libs.txt has ('1', 'jar'), worked out None", said)
