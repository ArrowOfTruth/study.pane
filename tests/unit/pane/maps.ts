// The maps (apps/shared/rules/maps.ts).
import test from 'node:test';
import type {ConceptMap} from '../../../apps/shared/rules/chart.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import * as maps from '../../../apps/shared/rules/maps.ts';
import {assert} from '../../helpers/unit.kit.ts';

void test('a section finds its part of the concept map', () => {
  const map: ConceptMap = {
    panels: [
      {
        type: 'panel',
        title: 'P',
        topics: '01',
        boxes: [
          {t: 'Paper skin', sl: ['a'], x: 0, y: 0, facts: []},
          {t: 'Front loop', sl: ['b'], x: 9, y: 0, facts: ['1']},
          {t: 'Long tail', sl: ['c'], x: 18, y: 0, facts: ['2']},
        ],
        arrows: [
          {a: 0, b: 1, facts: ['1']},
          {a: 1, b: 2, facts: ['2']},
        ],
      },
    ],
    facts: {
      1: {id: '1', src: '1-1 | p. 4', q: 'Q', a: 'A'},
      2: {id: '2', src: '1-2 | p. 6', q: 'R', a: 'B'},
    },
  };
  const items = [
    {section: '1-1', title: 'The front loop', printed: '3-4'},
    {section: '1-2', title: 'The long tail', printed: '5-6'},
    {section: '1-9', title: 'Elsewhere', printed: '9'},
  ];
  const got = maps.fits(map, [{n: 1, name: 'x', where: '1-1, 1-2'}], items);
  assert.deepEqual(
    [sure(got['1-1']).main, sure(got['1-2']).main, got['1-9']],
    [[1], [2], undefined],
  );
  assert.deepEqual(
    sure(sure(got['1-1']).chain).map(c => [c[0], c[2]]),
    [
      ['Paper skin', false],
      ['Front loop', true],
      ['Long tail', false],
    ],
  );
  assert.deepEqual(sure(got['1-2']).words, {id: '2', q: 'R', a: 'B', page: 6});
  assert.ok(
    maps.names('Activities 1-3, 8', {section: 'Activity 2', printed: '1'}) &&
      !maps.names('Activities 1-3, 8', {section: 'Activity 5', printed: '1'}),
  );
});
