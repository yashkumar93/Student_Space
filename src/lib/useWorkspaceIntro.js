import { useLayoutEffect } from 'react';
import gsap from 'gsap';

export default function useWorkspaceIntro(appRef, enabled, onFinish) {
  useLayoutEffect(() => {
    if (!enabled) return;
    const finish = () => onFinish?.();
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) {
      finish();
      return;
    }

    const context = gsap.context(() => {
      const select = gsap.utils.selector(appRef);
      const buttons = [
        ...select('.portal-cover-link, .polls-entry, .portal-course'),
        ...select('.portal-nav-actions > *, .study-launch'),
      ];
      const description = select('.classroom-intro p');
      const wipe = select('.workspace-wipe > span');
      if (description.length) gsap.set(description, { opacity: 0 });
      // Suspend the existing hover/press transitions while the buttons spring in.
      if (buttons.length) gsap.set(buttons, { transition: 'none', autoAlpha: 0, scale: 0.78, y: 12 });

      const intro = gsap.timeline({ onComplete: finish });
      if (wipe.length) intro.to(wipe, {
        xPercent: 101, duration: 0.48, stagger: 0.055, ease: 'power3.inOut',
      });
      if (description.length) intro.to(description, { opacity: 1, duration: 0.2 }, '-=0.2');
      if (buttons.length) intro.to(buttons, {
          autoAlpha: 1, scale: 1, y: 0, duration: 0.34, stagger: 0.085, ease: 'back.out(1.8)',
        });
    }, appRef);

    motion.addEventListener('change', finish);
    window.addEventListener('keydown', finish);
    window.addEventListener('pointerdown', finish);
    return () => {
      context.revert();
      motion.removeEventListener('change', finish);
      window.removeEventListener('keydown', finish);
      window.removeEventListener('pointerdown', finish);
    };
  }, [appRef, enabled, onFinish]);
}
