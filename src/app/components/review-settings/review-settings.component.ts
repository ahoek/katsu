import { Component, Input, inject } from '@angular/core';
import { IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';

import { FormKey, SettingsService } from '../../shared/settings.service';

type ToggleKey = FormKey | 'verb' | 'iAdjective' | 'naAdjective'
  | 'polite' | 'plain' | 'nonPast' | 'past' | 'positive' | 'negative';

interface Chip {
  key: ToggleKey;
  label: string;
  glyph?: string;
  icon?: string;
  note?: string;
}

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
  imports: [IonIcon, TranslatePipe],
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
    { key: 'polite', icon: 'briefcase-outline', label: 'setting.speech-level.formal' },
    { key: 'plain', icon: 'shirt-outline', label: 'setting.speech-level.informal' },
  ];

  readonly tenses: Chip[] = [
    { key: 'nonPast', icon: 'play-forward-outline', label: 'setting.tense.nonpast', note: 'setting.tense.nonpast-note' },
    { key: 'past', icon: 'play-back-outline', label: 'setting.tense.past' },
  ];

  readonly polarities: Chip[] = [
    { key: 'positive', glyph: '○', label: 'setting.positive/negative.positive' },
    { key: 'negative', glyph: '✕', label: 'setting.positive/negative.negative' },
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
