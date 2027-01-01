import { ComponentFixture, TestBed } from '@angular/core/testing';

import { KanjiViewService } from '../kanji-view.service';
import { StrokePadComponent } from './stroke-pad.component';

/** KanjiVG's 十. */
const STROKES = [
  'M14.5,49.58c3.79,0.55,7.56,0.52,11.28,0.06c17.97-2.27,37.09-4.89,56.96-5.53',
  'M52.19,14.25c1.15,1.15,2.01,3,2.01,5.02c0,0.97,0.08,58.48,0.08,76.1',
];

describe('the writing style of a pad', () => {
  let pad: ComponentFixture<StrokePadComponent>;
  let view: KanjiViewService;

  const all = (selector: string) => [...(pad.nativeElement as HTMLElement).querySelectorAll(selector)];
  const paths = (selector: string) => all(selector).map(path => path.getAttribute('d'));

  beforeEach(() => {
    localStorage.clear();
    view = TestBed.inject(KanjiViewService);
    pad = TestBed.createComponent(StrokePadComponent);
    pad.componentRef.setInput('strokes', STROKES);
    pad.componentRef.setInput('written', 1);
    pad.componentRef.setInput('showStroke', true);
    pad.detectChanges();
  });

  it("writes KanjiVG's own lines, without a canvas, as a plain line", () => {
    expect(paths('.ink')).toEqual([STROKES[0]]);
    expect(paths('.guide-stroke')).toEqual([STROKES[1]]);
    expect(all('canvas')).toHaveLength(0);
  });

  it('shows the strokes as they were drawn', () => {
    pad.componentRef.setInput('drawn', [[{ x: 1, y: 2 }, { x: 30, y: 4 }]]);
    pad.detectChanges();

    expect(paths('.ink')).toEqual(['M1.0,2.0L30.0,4.0']);
  });

  it('hands the ink to the canvas and back when the style changes', () => {
    view.setStyle('large');
    pad.detectChanges();
    expect(all('.ink')).toHaveLength(0);
    expect(all('canvas')).toHaveLength(2);

    view.setStyle('line');
    pad.detectChanges();
    expect(all('.ink')).toHaveLength(1);
    expect(all('canvas')).toHaveLength(0);
  });

  it('leaves a demonstration to the brush, but draws it itself as a line', () => {
    pad.componentRef.setInput('interactive', false);
    pad.detectChanges();
    expect(all('.guide-stroke')).toHaveLength(1);

    view.setStyle('letter');
    pad.detectChanges();
    expect(all('.guide-stroke')).toHaveLength(0);
  });
});
