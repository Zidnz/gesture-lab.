import { describe, expect, it } from 'vitest';
import { RuleClassifier } from '../src/core/classifier/rules';
import { gesturePose } from '../src/core/replay/poses';
import { makeRawHand } from '../src/core/replay/synth';
import type { GestureLabel } from '../src/core/types';

/** Seña "te amo" (ily): pulgar, índice y meñique extendidos; medio y anular doblados. */
describe('seña te amo (ily)', () => {
  const clf = new RuleClassifier();
  const classify = (label: GestureLabel, side: 'left' | 'right', roll = 0) => {
    const g = gesturePose(label);
    const hand = makeRawHand(g.pose, { side, wrist: [0.5, 0.75], size: 150, roll: g.roll + roll, yaw: g.yaw, pitch: g.pitch });
    return clf.classify({ landmarks: hand.landmarks, handedness: hand.handedness, aspect: 16 / 9 }).label;
  };

  it('se reconoce con ambas manos y con giro moderado', () => {
    for (const side of ['left', 'right'] as const) for (const roll of [-20, 0, 20]) expect(classify('ily', side, roll)).toBe('ily');
  });

  it('no roba a los gestos parecidos', () => {
    for (const label of ['open_palm', 'point', 'peace', 'thumbs_up', 'pinch', 'none'] as const) expect(classify(label, 'right')).not.toBe('ily');
  });

  it('los cuernos sin pulgar (pulgar doblado) no cuentan como te amo', () => {
    const g = gesturePose('ily');
    const tucked = gesturePose('palm_thumb_tucked').pose.thumb;
    const hand = makeRawHand({ ...g.pose, thumb: tucked }, { side: 'right', wrist: [0.5, 0.75], size: 150, roll: 0, yaw: 0, pitch: 0 });
    expect(clf.classify({ landmarks: hand.landmarks, handedness: hand.handedness, aspect: 16 / 9 }).label).not.toBe('ily');
  });
});

describe('IlyHold (sorpresa oculta)', () => {
  it('se activa al sostener 1 s, tolera parpadeos cortos y respeta la pausa', async () => {
    const { IlyHold, ILY_COOLDOWN_MS } = await import('../src/ui/loveSecret');
    const hold = new IlyHold();
    const fired: number[] = [];
    const run = (from: number, to: number, seen: (t: number) => boolean) => {
      for (let t = from; t <= to; t += 33) if (hold.update(seen(t), t)) fired.push(t);
    };
    // Parpadeo de 150 ms a la mitad: no reinicia la cuenta.
    run(0, 1100, (t) => !(t > 400 && t < 550));
    expect(fired).toHaveLength(1);
    expect(fired[0]!).toBeGreaterThanOrEqual(1000);
    // Durante la pausa no vuelve a dispararse aunque siga la seña.
    run(1133, 1100 + ILY_COOLDOWN_MS - 100, () => true);
    expect(fired).toHaveLength(1);
  });

  it('soltar la seña más de 250 ms reinicia la cuenta', async () => {
    const { IlyHold } = await import('../src/ui/loveSecret');
    const hold = new IlyHold();
    let fired = false;
    for (let t = 0; t <= 1600; t += 33) fired = hold.update(t < 700 || t > 1000, t) || fired;
    expect(fired).toBe(false);
  });
});
