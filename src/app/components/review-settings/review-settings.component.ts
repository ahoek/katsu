import { Component, Input, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { FormKey, SettingsService } from '../../shared/settings.service';

type ToggleKey = FormKey | 'verb' | 'iAdjective' | 'naAdjective'
  | 'polite' | 'plain' | 'nonPast' | 'past' | 'positive' | 'negative';

interface Chip {
  key: ToggleKey;
  label: string;
  glyph?: string;
  /** Path data of an own icon: 24 by 24, drawn as a line, never filled */
  icon?: string;
  note?: string;
}

const ICONS = {
  necktie: 'M8.5 2.8h7L13.8 7.5h-3.6zM10.2 7.5 7.2 17l4.8 4.5 4.8-4.5-3-9.5',
  tShirt: 'M9 4 3.8 6.6l1.9 4.5L8 10.3V20h8v-9.7l2.3.8 1.9-4.5L15 4a3 3 0 0 1-6 0z',
  // The upright bar is now: one runs on from it, the other lies before it
  fromNow: 'M5 6.5v11M5 12h15M15.5 7.5 20 12l-4.5 4.5',
  // The small inner circle makes the dot solid
  beforeNow: 'M19 6.5v11M19 12H8.6M3.4 12a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0M5.1 12a.9.9 0 1 0 1.8 0a.9.9 0 1 0-1.8 0',
  maru: 'M4.2 12a7.8 7.8 0 1 0 15.6 0a7.8 7.8 0 1 0-15.6 0',
  batsu: 'M5.8 5.8l12.4 12.4M18.2 5.8 5.8 18.2',
};

interface Group {
  title: string;
  /** Left out for the level: one of five, where the rest is any number of chips */
  chips?: Chip[];
}

/**
 * Chip-based selection of what to practise, shared by the home page and
 * the in-session settings modal on the review page. Changes are stored
 * immediately.
 */
@Component({
  selector: 'app-review-settings',
  templateUrl: './review-settings.component.html',
  styleUrls: ['./review-settings.component.scss'],
  imports: [TranslatePipe],
  host: { '[class.on-canvas]': 'onCanvas' },
})
export class ReviewSettingsComponent {
  settings = inject(SettingsService);

  /** Straight on the patterned canvas, so the groups need cards under them */
  @Input() onCanvas = false;

  readonly forms: Chip[] = [
    { key: 'normal', glyph: '〜', label: 'setting.form.normal' },
    { key: 'teForm', glyph: 'て', label: 'setting.form.te-form' },
    { key: 'volitional', glyph: 'よう', label: 'setting.form.volitional' },
    { key: 'taiForm', glyph: 'たい', label: 'setting.form.tai-form' },
    { key: 'tariForm', glyph: 'たり', label: 'setting.form.tari-form' },
    { key: 'potential', glyph: 'れる', label: 'setting.form.potential' },
    { key: 'imperative', glyph: 'ろ', label: 'setting.form.imperative' },
    { key: 'conditional', glyph: 'ば', label: 'setting.form.conditional', note: 'setting.form.conditional-note' },
    { key: 'passive', glyph: 'られる', label: 'setting.form.passive' },
    { key: 'causative', glyph: 'させる', label: 'setting.form.causative' },
    { key: 'causativePassive', glyph: 'させられる', label: 'setting.form.causative-passive' },
  ];

  readonly wordTypes: Chip[] = [
    { key: 'verb', glyph: '動', label: 'setting.part-of-speech.verb' },
    { key: 'iAdjective', glyph: 'い', label: 'setting.part-of-speech.i-adjective' },
    { key: 'naAdjective', glyph: 'な', label: 'setting.part-of-speech.na-adjective' },
  ];

  readonly speechLevels: Chip[] = [
    { key: 'polite', icon: ICONS.necktie, label: 'setting.speech-level.formal' },
    { key: 'plain', icon: ICONS.tShirt, label: 'setting.speech-level.informal' },
  ];

  readonly tenses: Chip[] = [
    { key: 'nonPast', icon: ICONS.fromNow, label: 'setting.tense.nonpast', note: 'setting.tense.nonpast-note' },
    { key: 'past', icon: ICONS.beforeNow, label: 'setting.tense.past' },
  ];

  readonly polarities: Chip[] = [
    { key: 'positive', icon: ICONS.maru, label: 'setting.positive/negative.positive' },
    { key: 'negative', icon: ICONS.batsu, label: 'setting.positive/negative.negative' },
  ];

  readonly levels = ['n5', 'n4', 'n3', 'n2', 'n1'];

  /** Level last: it only sets how hard the words are, not what is practised. */
  readonly cards: Group[][] = [
    [{ title: 'setting.group-title.form', chips: this.forms }],
    [
      { title: 'setting.group-title.part-of-speech', chips: this.wordTypes },
      { title: 'setting.group-title.speech-level', chips: this.speechLevels },
      { title: 'setting.group-title.tense', chips: this.tenses },
      { title: 'setting.group-title.positive/negative', chips: this.polarities },
      { title: 'setting.group-title.jlpt-level' },
    ],
  ];

  isOn(key: ToggleKey): boolean {
    return this.settings[key] && this.settings.isAvailable(key);
  }

  toggle(key: ToggleKey) {
    this.settings[key] = !this.settings[key];
    this.settings.store();
  }

  isDisabled(chip: Chip): boolean {
    return !this.settings.isAvailable(chip.key);
  }

  setLevel(level: string) {
    this.settings.jlptLevel = level;
    this.settings.store();
  }
}
