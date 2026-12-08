/** Estilos del selector de modo y del modo Escribir (se inyectan al montar y se quitan al desmontar). */
const TOP = 'calc(max(var(--space-3), env(safe-area-inset-top)) + 56px)';

export const MODE_CSS = `
.draw-mode {
  position: absolute;
  z-index: 8;
  top: ${TOP};
  right: var(--space-4);
  display: inline-flex;
  padding: 4px;
  gap: 4px;
  border-radius: var(--radius-pill);
}
.draw-mode button {
  min-height: 36px;
  padding: 0 var(--space-4);
  border: 0;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--text-muted);
  font: 600 var(--text-sm) var(--font-body);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}
.draw-mode button[aria-pressed='true'] {
  background: var(--accent);
  color: var(--plum-900);
  box-shadow: var(--glow);
}
.draw-mode button:focus-visible { outline: 2px solid var(--accent-2); outline-offset: 2px; }
.draw-palette.is-hidden, .draw-actions.is-hidden { display: none; }
@media (max-width: 720px) {
  .draw-mode { right: 50%; transform: translateX(50%); }
  .draw-palette { top: calc(${TOP} + 56px); }
}
`;

export const WRITE_CSS = `
.write-line {
  position: absolute;
  z-index: 3;
  top: ${TOP};
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  min-height: 84px;
  max-width: min(860px, calc(100vw - 260px));
  padding: var(--space-3) var(--space-6);
  border-radius: var(--radius-lg);
  pointer-events: none;
  transition: box-shadow var(--dur-slow) var(--ease-out), border-color var(--dur-slow) var(--ease-out);
}
.write-line.is-love { border-color: var(--accent-3); box-shadow: 0 0 40px rgba(255, 159, 208, 0.55); }
.write-text {
  display: flex;
  flex-wrap: wrap;
  font-family: var(--font-display);
  font-size: clamp(2.2rem, 6vw, 4.2rem);
  line-height: 1.1;
  letter-spacing: 0.06em;
  background: var(--grad-text);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.write-char { display: inline-block; }
.write-char.is-space { width: 0.45em; }
.write-hint.is-hidden { opacity: 0; }
.write-char.is-new { animation: write-pop 520ms var(--ease-spring) both; }
@keyframes write-pop {
  from { opacity: 0; transform: translateY(26px) scale(0.4); filter: blur(8px); }
  to { opacity: 1; transform: none; filter: none; }
}
.write-placeholder {
  white-space: nowrap;
  font-family: var(--font-body);
  font-size: var(--text-lg);
  letter-spacing: 0;
  color: var(--text-muted);
  -webkit-text-fill-color: var(--text-muted);
}
.write-caret {
  width: 3px;
  height: 0.9em;
  margin-left: 6px;
  font-size: clamp(2.2rem, 6vw, 4.2rem);
  border-radius: 2px;
  background: var(--accent);
  animation: write-blink 1.1s steps(1) infinite;
}
@keyframes write-blink { 50% { opacity: 0; } }
.write-hint {
  position: absolute;
  z-index: 3;
  top: calc(${TOP} + 100px);
  left: 50%;
  transform: translateX(-50%);
  margin: 0;
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-pill);
  font-size: var(--text-sm);
  color: var(--text-muted);
  text-align: center;
  pointer-events: none;
  width: max-content;
  max-width: calc(100vw - 32px);
}
.write-choices {
  position: absolute;
  z-index: 5;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  display: none;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
}
.write-choices.is-open { display: flex; animation: write-fade 260ms var(--ease-out) both; }
@keyframes write-fade { from { opacity: 0; transform: translate(-50%, -44%); } }
.write-choices-label {
  margin: 0;
  padding: var(--space-1) var(--space-4);
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--bg) 70%, transparent);
  color: var(--text);
  font-size: var(--text-md);
}
.write-choices-row { display: flex; gap: var(--space-4); }
.write-bubble {
  --dwell: 0;
  position: relative;
  width: 96px;
  height: 96px;
  border-radius: 50%;
  border: 2px solid var(--border);
  background: radial-gradient(circle at 35% 30%, rgba(255,255,255,0.25), transparent 55%), color-mix(in srgb, var(--violet-500) 45%, var(--bg));
  color: var(--text);
  font: 600 2.6rem var(--font-display);
  cursor: pointer;
  box-shadow: 0 0 26px rgba(185, 140, 255, 0.45);
  transition: transform var(--dur-fast) var(--ease-spring), border-color var(--dur-fast);
}
.write-bubble::after {
  content: '';
  position: absolute;
  inset: -6px;
  border-radius: 50%;
  background: conic-gradient(var(--accent-2) calc(var(--dwell) * 360deg), transparent 0);
  -webkit-mask: radial-gradient(circle, transparent 62%, #000 63%);
  mask: radial-gradient(circle, transparent 62%, #000 63%);
}
.write-bubble:hover, .write-bubble.is-hover { transform: scale(1.12); border-color: var(--accent-2); }
.write-bubble-x { width: 64px; height: 64px; align-self: center; font-size: 1rem; background: color-mix(in srgb, var(--bg) 70%, transparent); }
.write-penguin {
  position: absolute;
  z-index: 4;
  left: 50%;
  bottom: calc(max(var(--space-4), env(safe-area-inset-bottom)) + 150px);
  opacity: 0;
  transform: translate(-50%, 30px) scale(0.6);
  pointer-events: none;
  transition: opacity 300ms var(--ease-out), transform 420ms var(--ease-spring);
}
.write-penguin.is-on { opacity: 1; transform: translate(-50%, 0) scale(1); }
.write-penguin.is-on svg { animation: write-hop 700ms var(--ease-out) 3; }
@keyframes write-hop {
  0%, 100% { transform: translateY(0) rotate(0); }
  30% { transform: translateY(-22px) rotate(-8deg); }
  60% { transform: translateY(0) rotate(6deg); }
}
.write-phrase { z-index: 4; }
@media (max-width: 720px) {
  .write-line { top: calc(${TOP} + 56px); max-width: calc(100vw - 24px); padding: var(--space-2) var(--space-4); min-height: 64px; }
  .write-placeholder { font-size: var(--text-md); }
  .write-text { font-size: clamp(1.6rem, 8vw, 2.6rem); letter-spacing: 0.02em; }
  .write-caret { font-size: clamp(1.6rem, 8vw, 2.6rem); }
  .write-bubble { width: 72px; height: 72px; font-size: 2rem; }
  .write-hint { top: calc(${TOP} + 132px); }
}
@media (prefers-reduced-motion: reduce) {
  .write-char.is-new, .write-penguin.is-on svg, .write-choices.is-open, .write-caret { animation: none; }
  .write-penguin { transition: opacity 1ms; }
}
`;
