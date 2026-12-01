import { ema } from '../dsp/mathutil';
import { AFFINITY, DIRECTOR } from './mappingConfig';
import { scoreTerms } from './VisualMapper';
import { ENVIRONMENTS, type EnvironmentId, type MusicalInterpretation } from './types';

/**
 * Chooses which visual environment currently expresses the music, and crossfades between them.
 *
 * Each environment has an "affinity" with the music's character (see AFFINITY). To avoid
 * flicker the director is deliberately conservative: a challenger must lead by a margin for
 * several seconds, and the current environment must have been shown for a minimum dwell time.
 * Switching is therefore a slow compositional decision, not a reaction to individual notes.
 */
export class EnvironmentDirector {
  readonly weights: Record<EnvironmentId, number> = { ribbons: 1, garden: 0, waves: 0 };
  readonly affinity: Record<EnvironmentId, number> = { ribbons: 0, garden: 0, waves: 0 };
  dominant: EnvironmentId = 'ribbons';
  private dwell = 0;
  private challenge = 0;
  private challenger: EnvironmentId | null = null;
  private heard = 0;
  private decided = false;

  reset(): void {
    this.weights.ribbons = 1;
    this.weights.garden = 0;
    this.weights.waves = 0;
    this.dominant = 'ribbons';
    this.dwell = this.challenge = this.heard = 0;
    this.challenger = null;
    this.decided = false;
  }

  update(i: MusicalInterpretation, dt: number, forced: EnvironmentId | null): void {
    for (const e of ENVIRONMENTS) this.affinity[e] = scoreTerms(i, 0, AFFINITY[e]);

    let target: EnvironmentId;
    if (forced) {
      target = forced;
      this.dominant = forced;
      this.dwell = 0;
      this.challenge = 0;
      this.decided = true;
    } else {
      if (i.listening > 0.5) this.heard += dt;
      this.dwell += dt;
      if (!this.decided && this.heard >= DIRECTOR.warmup) {
        this.dominant = this.best();
        this.decided = true;
        this.dwell = 0;
      }
      const c = this.best();
      if (c !== this.dominant && this.affinity[c] > this.affinity[this.dominant] + DIRECTOR.margin) {
        if (this.challenger === c) this.challenge += dt;
        else {
          this.challenger = c;
          this.challenge = dt;
        }
        if (this.challenge >= DIRECTOR.challengeSeconds && this.dwell >= DIRECTOR.minDwellSeconds) {
          this.dominant = c;
          this.dwell = 0;
          this.challenge = 0;
          this.challenger = null;
        }
      } else {
        this.challenge = Math.max(0, this.challenge - dt * 2);
      }
      target = this.dominant;
    }

    let sum = 0;
    for (const e of ENVIRONMENTS) {
      this.weights[e] = ema(this.weights[e], e === target ? 1 : 0, dt, forced ? 0.5 : DIRECTOR.fadeTau);
      sum += this.weights[e];
    }
    for (const e of ENVIRONMENTS) this.weights[e] /= sum || 1;
  }

  private best(): EnvironmentId {
    let b: EnvironmentId = this.dominant;
    for (const e of ENVIRONMENTS) if (this.affinity[e] > this.affinity[b]) b = e;
    return b;
  }
}
