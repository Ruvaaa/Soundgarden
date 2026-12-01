import type { SourceKind } from '../types';
import { useSoundgarden, useUi } from './context';
import { Icon } from './icons';
import type { IconName } from './icons';
import { radioKeyDown } from './radio';

interface SourceOption {
  id: SourceKind;
  name: string;
  sub: string;
  icon: IconName;
}

const SOURCES: readonly SourceOption[] = [
  { id: 'demo', name: 'Demo sound', sub: 'Generated live, no setup', icon: 'demo' },
  { id: 'file', name: 'Audio file', sub: 'MP3, WAV, OGG, M4A…', icon: 'file' },
  { id: 'mic', name: 'Microphone', sub: 'Listen to the room', icon: 'mic' },
  { id: 'tab', name: 'Browser tab', sub: 'YouTube, Spotify web…', icon: 'tab' },
  { id: 'system', name: 'System audio', sub: 'Where the browser allows', icon: 'system' },
];

/** The input selector. Only the selected source can drive the visuals. */
export function SourcePicker() {
  const { runtime, controller } = useSoundgarden();
  const { selected } = useUi();
  const support = runtime.audio.support;
  const firstEnabled = SOURCES.find((s) => support[s.id].ok)?.id;

  return (
    <div className="sg-sources" role="radiogroup" aria-label="Audio source" onKeyDown={radioKeyDown}>
      {SOURCES.map((s) => {
        const sup = support[s.id];
        const on = selected === s.id;
        const tabbable = on || (selected === null && s.id === firstEnabled);
        return (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={on}
            className="sg-source"
            data-source={s.id}
            disabled={!sup.ok}
            title={sup.ok ? undefined : sup.reason}
            tabIndex={tabbable ? 0 : -1}
            onClick={() => void controller.selectSource(s.id)}
          >
            <Icon name={s.icon} />
            <span>
              <span className="sg-source-name">{s.name}</span>
              <span className="sg-source-sub">{sup.ok ? s.sub : (sup.reason ?? 'Not available')}</span>
            </span>
            <span className="sg-tag">{s.id === 'system' && sup.ok ? 'varies' : ''}</span>
          </button>
        );
      })}
    </div>
  );
}
