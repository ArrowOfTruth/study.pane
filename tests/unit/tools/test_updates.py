"""Tests of tools/build/updates.py: what's newer, taking it, and leaving one out."""

import hashlib
import json
import os
import re
import urllib.error
import urllib.request
from email.message import Message
from pathlib import Path
from typing import override
from unittest import mock

import updates
from standins import Case, Programs, Site

NPM, PYPI = 'https://registry.npmjs.org', 'https://pypi.org/pypi'
RELEASES = 'https://api.github.com/repos'
LICENSE = 'You  may\nuse it.\n\nReally.'
LIST = f"""<list><license id="x">{LICENSE}</license>
<remotePackage path="build-tools;38.0.0"><uses-license ref="x"/></remotePackage>
<remotePackage path="platforms;android-38"><uses-license ref="x"/></remotePackage></list>"""
AGREED = hashlib.sha1(b'You may use it.\n\nReally.', usedforsecurity=False).hexdigest()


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
        self.instead(updates.time, sleep=waits.append)
        with self.assertRaises(OSError):
            updates.get('https://x/')
        self.assertEqual((len(site.asked), waits), (4, [3, 3, 3]))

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
        self.instead(updates.time, sleep=lambda _: None)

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

    def test_one_that_is_left_out_without_another_is_a_fault(self) -> None:
        """One that is left out without another is a fault."""
        with self.assertRaisesRegex(ValueError, 'no other'):
            updates.newest('1.0', ['1.0'], {'1.0'})


class Newer(Case):
    """A made-up internet where some things are newer, and copies of the real lists."""

    site: Site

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
        self.instead(
            updates,
            PANE=self.folder,
            FLOWS=[flow],
            INSTALLER=self.folder / 'installer',
            CHECKERS=self.put('standards.txt', 'ruff==1.0\n'),
            HELD=self.folder / 'held.json',
            NEEDS=self.put('needs.txt', '# what is needed\npymupdf\npillow\n'),
            SDK=self.folder / 'sdk',
            ON_GITHUB=False,
            **copies,
        )
        have = updates.in_use(updates.listed())
        lock = json.loads(copies['CHECKERS_LOCK'].read_text())
        self.site = Site(
            {
                updates.LIST: LIST,
                f'{NPM}/-/package/electron/dist-tags': '{"latest": "999.0.0"}',
                f'{NPM}/-/package/electron-builder/dist-tags': '{"latest": "1.0.0"}',
                f'{NPM}/c8/latest': '{"version": "1.0.1"}',
                f'{PYPI}/ruff/json': json.dumps(
                    {'info': {'version': '1.0'}, 'releases': {'1.0': 1, '0.9': 1}}
                ),
                f'{RELEASES}/actions/cache/releases/latest': '{"tag_name": "v6.1"}',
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
                    f'{RELEASES}/{"/".join(its["url"].split("/")[3:5])}/releases?per_page=30': (
                        json.dumps([{'tag_name': f'v{its["version"]}'}])
                    )
                    for its in lock.values()
                },
            }
        )
        self.instead(urllib.request, urlopen=self.site.urlopen)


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
        del self.site.has[f'{NPM}/c8/latest']
        updates.report()
        self.assertIn('COULD NOT LOOK: HTTPError', self.printed.getvalue())

    def test_nothing_newer(self) -> None:
        """Nothing newer."""
        self.instead(updates, versions=lambda: ([('a', 'b', '1', '1')], []))
        self.assertEqual(updates.report(), [])
        self.assertIn('newest of everything: 1 parts', self.printed.getvalue())

    def test_one_that_broke_something_is_left_out(self) -> None:
        """One that broke something is left out."""
        updates.hold('electron', '999.0.0', 'pages stay white')
        updates.hold('c8', '1.0.1', 'counts wrong')
        updates.hold('ruff', '1.0', 'stops')
        updates.hold('pymupdf', '2.10', 'no text')
        updates.hold('pymupdf', '2.9', 'no text')
        self.site.has |= {
            f'{NPM}/electron': '{"versions": {"998.0.0": {}, "999.0.0": {}}}',
            f'{NPM}/c8': '{"versions": {"1.0.0": {}, "1.0.1": {}}}',
        }
        new = {x[1]: x[3] for x in updates.report()}
        self.assertNotIn('c8', new)
        self.assertEqual(new['ruff'], '0.9')
        self.assertIn(
            'Left out: c8 1.0.1, which broke this: counts wrong', self.printed.getvalue()
        )
        self.assertIn('\npymupdf!=2.9,!=2.10\npillow\n', updates.NEEDS.read_text())

    def test_a_license_that_nobody_agreed_to(self) -> None:
        """A license that nobody agreed to."""
        said = updates.agreed(['build-tools;38.0.0'])
        self.assertIn('a license to agree to first', said or '')
        self.put('sdk/licenses/x', AGREED)
        self.assertIsNone(updates.agreed(['build-tools;38.0.0']))


class Taking(Newer):
    """Taking what's newer, with made-up programs."""

    programs: Programs

    @override
    def setUp(self) -> None:
        super().setUp()

        def does(words: list[str]) -> str:
            if 'install' in words and '--prefix' in words:
                at = Path(words[words.index('--prefix') + 1]) / 'package-lock.json'
                parts = {'c8': {'version': '1.0.1', 'funding': 'x', 'deprecated': 'y'}}
                at.write_text(json.dumps({'packages': parts}))
            return ''

        self.programs = Programs(does)
        self.instead(updates.subprocess, run=self.programs.run)
        self.instead(updates.shutil, which=lambda _: 'npm')
        self.put('sdk/licenses/x', AGREED)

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
        self.assertEqual(lock, {'packages': {'c8': {'version': '1.0.1'}}})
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
        updates.python_checkers([('checkers from PyPI', 'ruff', '1.0', '2.0')])
        self.assertEqual(updates.CHECKERS.read_text(), 'ruff==2.0\n')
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


class Commands(Case):
    """What each command does."""

    def test_each(self) -> None:
        """Each."""
        did: list[object] = []
        self.instead(
            updates,
            latest=lambda: did.append('latest'),
            report=lambda: did.append('report'),
            hold=lambda *a: did.append(a),
            test=lambda: did.append('test'),
            HELD=self.folder / 'none.json',
        )
        for command in (['latest'], ['hold', 'x', '1', 'why'], [], ['test'], ['names']):
            updates.main(command)
        self.assertEqual(did, ['latest', ('x', '1', 'why'), 'report', 'test'])
        self.assertEqual(self.printed.getvalue(), 'java=latest\npython=3.x\nnode=latest\n')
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
