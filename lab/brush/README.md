# Brush lab

The place to tune the brush the app writes with. The brush itself is in
`src/kanji/brush`; here are a page to write on and a renderer to compare with.

```sh
node lab/brush/build.mjs                                   # no npm install needed
python3 -m http.server 4310 --directory lab/brush/dist     # the page to write on
node lab/brush/dist/render.mjs out.png 永花道 620 3 0.85 letter 1   # kanji, px, columns, ink, large|letter, weight
```

Nothing here draws the shape of a stroke. `gesture.ts` turns a line into what a
hand does: where the brush is, how hard it is pressed, which way it leans, how
fast it goes. `ink.ts` moves 460 hairs through that and lets the paper decide
what sticks. The slanted landings, the shoulders and the torn ends follow.

- The footprint is a drop that keeps pointing up and left. That one fact gives a
  横 its slanted start and a 折れ its shoulder, so correct the lean or the
  pressure before adding a shape.
- Pressing harder must not lift the top edge: the tip stays on it and the heel
  goes out (`edge`).
- Stroke types are tuned one by one, in the `switch` on `ending` and `opening`.
- A stroke still being written is planned with its expected length, so the
  pressure is already right before it is finished.

Two hands write the same strokes (`style.ts`): `LARGE`, one big brush on 半紙, and
`LETTER`, the small brush of a letter. `layout.ts` comes before either of them:

- KanjiVG is drawn nearly square, so level strokes are made to climb and a last
  upright is carried further down.
- The ㇏ of 人 slides up its ㇒ (`leant`), and a ㇒ swings out further to the left
  than KanjiVG draws it (`swung`).
- A stroke is only as heavy as the room beside it allows. Without that the left
  half of 新 or 親 clogs.

Weight and texture were compared by eye with photographs of お手本 on 半紙. A
textbook face is about half as heavy as a real brush, which is what held the
first attempt (branch `kanji-brush-strokes`) back.

Proportions and endings were checked for the whole deck against the textbook face
Kyokasho and the brush faces BiauKai and Weibei, all three part of macOS.
