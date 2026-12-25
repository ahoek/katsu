import { TestBed } from '@angular/core/testing';

import { SettingsService } from '../../shared/settings.service';
import { FuriganaComponent } from './furigana.component';

/**
 * Where the reading goes over a word: each run of kanji gets the stretch of
 * the reading that the kana around it leave over.
 */
describe('FuriganaComponent', () => {
  let settings: { noFurigana: boolean };

  const render = (word: string | undefined, reading: string, mode = 'furigana') => {
    const component = TestBed.createComponent(FuriganaComponent).componentInstance;
    component.mode = mode;
    component.input = { word, reading };
    return component.output;
  };

  beforeEach(() => {
    settings = { noFurigana: false };
    TestBed.configureTestingModule({
      imports: [FuriganaComponent],
      providers: [{ provide: SettingsService, useValue: settings }],
    });
  });

  it.each([
    ['食べる', 'たべる', '<ruby>食<rt>た</rt></ruby>べる'],
    ['高い', 'たかい', '<ruby>高<rt>たか</rt></ruby>い'],
    ['勉強する', 'べんきょうする', '<ruby>勉強<rt>べんきょう</rt></ruby>する'],
    ['尤も', 'もっとも', '<ruby>尤<rt>もっと</rt></ruby>も'],
    ['可愛い', 'かわいい', '<ruby>可愛<rt>かわい</rt></ruby>い'],
    ['仕事', 'しごと', '<ruby>仕事<rt>しごと</rt></ruby>'],
    ['お願いする', 'おねがいする', 'お<ruby>願<rt>ねが</rt></ruby>いする'],
    ['取り消す', 'とりけす', '<ruby>取<rt>と</rt></ruby>り<ruby>消<rt>け</rt></ruby>す'],
    ['時々', 'ときどき', '<ruby>時々<rt>ときどき</rt></ruby>'],
  ])('puts the reading of %s over its kanji', (word, reading, markup) => {
    expect(render(word, reading)).toBe(markup);
  });

  it('shows a word written in kana as it is', () => {
    expect(render('する', 'する')).toBe('する');
    expect(render(undefined, 'きれい')).toBe('きれい');
  });

  it('leaves the reading off when furigana are switched off', () => {
    settings.noFurigana = true;

    expect(render('食べる', 'たべる')).toBe('食べる');
  });

  it('writes the reading in rōmaji when asked', () => {
    expect(render('食べる', 'たべる', 'romaji')).toBe('taberu');
  });
});
