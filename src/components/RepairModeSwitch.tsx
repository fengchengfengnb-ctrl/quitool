import { useLayoutEffect, useRef } from 'react';
import { Sparkles, Zap } from 'lucide-react';
import type { RepairMode } from '../types';
import '../RepairModeGlass.css';

interface SwitchProps {
  mode: RepairMode;
  busy: boolean;
  confirm: (next: RepairMode) => void;
}

const names = ['快速', '精细'];
const clamp = (v: number) => Math.max(0, Math.min(1, v));

function Labels({ solid = false }) {
  return (
    <>
      {names.map((name, i) => {
        const Icon = i ? Sparkles : Zap;
        return (
          <span key={name}>
            <Icon size={21} strokeWidth={solid ? 1.8 : 1.65} fill={solid ? 'currentColor' : 'none'} />
            {name}
          </span>
        );
      })}
    </>
  );
}

export function RepairModeSwitch({ mode, busy, confirm }: SwitchProps) {
  const track = useRef<HTMLDivElement>(null);
  const sync = useRef<(index: number) => void>(null);
  const callback = useRef(confirm);
  useLayoutEffect(() => {
    callback.current = confirm;
    sync.current?.(Number(mode === 'fine'));
  }, [confirm, mode]);
  useLayoutEffect(() => {
    const root = track.current!;
    const thumb = root.querySelector<HTMLElement>('.lg-thumb')!;
    const lens = root.querySelector<HTMLElement>('.lg-lens')!;
    const radios = Array.from(root.querySelectorAll('button'));
    const small = matchMedia('(max-width: 850px)');
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    let chosen = Number(root.dataset.mode === 'fine'),
      x = chosen,
      v = 0,
      lift = 0,
      vy = 0,
      stretch = 0,
      speed = 0;
    let frame = 0,
      prev = 0,
      pulse = 0;
    type Grip = {
      id: number;
      x: number;
      y: number;
      base: number;
      side: number;
      drag: boolean;
      time: number;
      last: number;
      unit: number;
    };
    let grip: Grip | null = null;

    function paint() {
      const radius = small.matches ? 23 : 25;
      const sx = 1 + .064 * lift + stretch,
        sy = 1 + .098 * lift - stretch * .38;
      const offset = (2 - sx) * x;
      // Counter-transform the duplicate around the moving optical centre.
      const zoom = 1.015 + .105 * lift + stretch * .65;
      const centre = (offset + sx / 2) / 2;
      thumb.style.transform = 'translate3d(' + offset * 100 + '%,0,0) scale(' + sx + ',' + sy + ')';
      lens.style.transform = 'translate3d(' + (25 - centre * 100 / sx) + '%,0,0) scale(' + 1 / sx + ',' + 1 / sy + ')';
      lens.style.setProperty('--zoom', String(zoom));
      root.style.setProperty('--rx', radius * sx + 'px');
      root.style.setProperty('--ry', radius * sy + 'px');
      root.style.setProperty('--begin', offset * 50 + '%');
      root.style.setProperty('--end', (offset + sx) * 50 + '%');
    }

    function tick(now: number) {
      frame = 0;
      let elapsed = Math.min(.12, Math.max(0, (now - prev) / 1000));
      prev = now;
      const up = grip || now < pulse ? 1 : 0;
      if (media.matches) {
        if (!grip) x = chosen;
        lift = vy = v = stretch = speed = 0;
      } else {
        while (elapsed > 0) {
          const dt = Math.min(elapsed, 1 / 240);
          if (!grip) {
            v += ((chosen - x) * 470 - v * 36) * dt;
            x = clamp(x + v * dt);
          }
          vy += ((up - lift) * 880 - vy * 49) * dt;
          lift = clamp(lift + vy * dt);
          speed *= Math.exp(-17 * dt);
          stretch += (Math.min(.035, Math.max(Math.abs(v), speed) * .004) - stretch) * (1 - Math.exp(-32 * dt));
          elapsed -= dt;
        }
      }
      const moving = !media.matches && (
        (!grip && (up || Math.abs(chosen - x) > .00025 || Math.abs(v) > .008)) ||
        Math.abs(up - lift) > .002 || Math.abs(vy) > .025 || stretch > .0002 || speed > .05
      );
      if (moving) {
        frame = requestAnimationFrame(tick);
      } else {
        if (!grip) {
          x = chosen;
          root.dataset.phase = 'idle';
        }
        lift = media.matches ? 0 : up;
        v = vy = stretch = speed = 0;
      }
      paint();
    }

    function wake() {
      if (!frame) {
        prev = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }

    function release() {
      const old = grip;
      grip = null;
      if (old && root.hasPointerCapture(old.id)) root.releasePointerCapture(old.id);
    }

    function settle(next: number, flash: boolean, focus = false) {
      release();
      pulse = flash ? performance.now() + 100 : 0;
      root.dataset.phase = 'settling';
      if (chosen !== next) {
        chosen = next;
        callback.current(next ? 'fine' : 'fast');
      }
      if (focus) radios[chosen].focus({
        preventScroll: true
      });
      wake();
    }
    // A retry after a model error can also change the mode from the editor.
    sync.current = index => {
      if (index !== chosen) {
        chosen = index;
        settle(index, false);
      }
    };

    function cancel() {
      if (grip) settle(chosen, false);
    }

    function down(e: PointerEvent) {
      if (!e.isPrimary) {
        cancel();
        return;
      }
      if (busy || grip || e.button !== 0) return;
      const rect = root.getBoundingClientRect(),
        unit = (rect.width - 16) / 2;
      const p = (e.clientX - rect.left - 8) / unit;
      grip = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        side: +(p >= 1),
        base: p >= x && p <= x + 1 ? x : p - .5,
        drag: false,
        time: e.timeStamp,
        last: x,
        unit
      };
      root.setPointerCapture(e.pointerId);
      root.dataset.phase = 'pressed';
      v = pulse = 0;
      wake();
    }

    function move(e: PointerEvent) {
      const a = grip;
      if (!a || e.pointerId !== a.id) return;
      const dx = e.clientX - a.x,
        dy = e.clientY - a.y;
      if (!a.drag) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
        if (Math.abs(dy) >= Math.abs(dx)) {
          cancel();
          return;
        }
        a.drag = true;
        root.dataset.phase = 'dragging';
      }
      const p = clamp(a.base + dx / a.unit);
      // Soften the final 10% of travel without crossing either edge.
      const z = Math.min(p, 1 - p);
      const edge = z < .1 ? z * (.4 + 6 * z) : z;
      x = p < .5 ? edge : 1 - edge;
      speed = Math.min(15, 1000 * Math.abs(x - a.last) / Math.max(4, e.timeStamp - a.time));
      a.last = x;
      a.time = e.timeStamp;
      wake();
    }

    function up(e: PointerEvent) {
      if (!grip || e.pointerId !== grip.id) return;
      move(e);
      if (!grip) return;
      settle(grip.drag ? Math.round(x) : grip.side, !grip.drag && lift < .7, e.pointerType === 'mouse');
    }

    function abort(e: PointerEvent) {
      if (e.pointerId === grip?.id) cancel();
    }

    function keyboard(e: KeyboardEvent) {
      if (busy || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key;
      const i = radios.indexOf(e.target as HTMLButtonElement);
      if (i < 0) return;
      let target = i;
      if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(key)) target = 1 - i;
      else if (key === 'Home') target = 0;
      else if (key === 'End') target = 1;
      else if (key !== ' ' && key !== 'Enter') return;
      e.preventDefault();
      if (!e.repeat) settle(target, true, true);
    }

    function click(e: MouseEvent) {
      // Pointer activations were handled on release. Accept assistive clicks.
      const i = radios.indexOf(e.target as HTMLButtonElement);
      if (!busy && !grip && e.detail === 0 && i >= 0) settle(i, true, true);
    }

    function blur(e: FocusEvent) {
      if (!root.contains(e.relatedTarget as Node)) cancel();
    }
    const events = {
      pointerdown: down,
      pointermove: move,
      pointerup: up,
      pointercancel: abort,
      lostpointercapture: abort,
      keydown: keyboard,
      click,
      focusout: blur
    };
    for (const [k, fn] of Object.entries(events)) root.addEventListener(k, fn as EventListener);

    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') cancel();
    }
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', cancel);
    window.addEventListener('scroll', cancel);
    document.addEventListener('visibilitychange', cancel);
    small.addEventListener('change', paint);
    root.dataset.phase = 'idle';
    paint();
    return () => {
      for (const [k, fn] of Object.entries(events)) root.removeEventListener(k, fn as EventListener);
      window.removeEventListener('keydown', escape);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('scroll', cancel);
      small.removeEventListener('change', paint);
      sync.current = null;
      document.removeEventListener('visibilitychange', cancel);
      release();
      cancelAnimationFrame(frame);
    };
  }, [busy]);

  const selected = Number(mode === 'fine');
  return (
    <div
      ref={track}
      className="lg-track"
      data-testid="mode-switch"
      data-mode={mode}
      role="radiogroup"
      aria-label="修复方式"
      aria-disabled={busy}
      aria-describedby="mode-description"
    >
      <div className="rail">
        <div aria-hidden="true" className="labels left"><Labels /></div>
        <div aria-hidden="true" className="labels right"><Labels /></div>
        <div aria-hidden="true" data-testid="mode-thumb" className="lg-thumb">
          <div className="labels lg-lens"><Labels solid /></div>
        </div>
        {names.map((name, i) => (
          <button
            type="button"
            key={name}
            role="radio"
            aria-checked={i === selected}
            aria-label={name}
            disabled={busy}
            tabIndex={i === selected ? 0 : -1}
            data-testid={i ? 'mode-fine' : 'mode-fast'}
          />
        ))}
      </div>
    </div>
  );
}
