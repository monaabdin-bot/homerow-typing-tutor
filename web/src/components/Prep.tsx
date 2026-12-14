import { Icon } from './Icon';

export const TIPS = [
  'Accuracy before speed. Speed grows naturally once your fingers know the way.',
  'Return to the home row after every reach. Feel the bumps on F and J.',
  'Keep your eyes on the screen. If you look down, your hands stop learning.',
  'Use a steady rhythm, like walking, not sprinting. Even beats every time.',
  'Use the Shift key on the opposite hand from the letter you are typing.',
  'Relax your shoulders and keep your wrists level and loose.',
  'A short break is better than practising tired. Stretch your fingers, then continue.',
  'Old two-finger habits feel faster at first. Trust the correct finger: it wins in the end.',
  'Compare yourself with your own last attempt, not with anyone else.',
  'Thumbs rest lightly on the space bar. No need to look for it.',
];

const ITEMS = [
  { icon: 'posture', title: 'Sit upright', text: 'Back supported, shoulders relaxed.' },
  { icon: 'feet', title: 'Feet flat', text: 'Flat on the floor or on a support.' },
  { icon: 'monitor', title: 'Screen at eye level', text: 'Chair and monitor at a comfortable height.' },
  { icon: 'wrist', title: 'Neutral wrists', text: 'Level and loose, not resting on the edge.' },
  { icon: 'eye', title: 'Eyes on the screen', text: 'Not on your hands.' },
  { icon: 'hand', title: 'Home row, right finger', text: 'Every key has its finger. Return home after each reach.' },
  { icon: 'quiet', title: 'Work quietly', text: 'No talking, no distracting classmates.' },
  { icon: 'target', title: 'Accuracy before speed', text: 'Steady rhythm and patience.' },
  { icon: 'x', title: 'No two-finger typing', text: 'Old habits stay off the keyboard.' },
  { icon: 'chart', title: 'Beat your own best', text: 'Focus on your personal improvement.' },
];

export function PrepReminder({ onReady }: { onReady: () => void }) {
  return (
    <div className="card pad-lg" style={{ width: '100%' }}>
      <div className="row between wrap" style={{ marginBottom: 18 }}>
        <div>
          <h1 style={{ fontSize: '1.45rem' }}>Before you start</h1>
          <p className="muted">Take ten seconds to set up. Good habits now make typing effortless later.</p>
        </div>
        <button className="btn primary lg" onClick={onReady} autoFocus>I'm ready<Icon name="arrow-right" /></button>
      </div>
      <div className="prep-grid">
        {ITEMS.map((i) => (
          <div key={i.title} className="prep-item">
            <div className="pi"><Icon name={i.icon} size={22} /></div>
            <div><b>{i.title}</b><span>{i.text}</span></div>
          </div>
        ))}
      </div>
    </div>
  );
}
