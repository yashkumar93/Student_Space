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
      const letters = select('.workspace-letter');
      gsap.set(letters, { opacity: 0 });
      gsap.set('.classroom-intro p', { opacity: 0 });
      // Suspend the existing hover/press transitions while the buttons spring in.
      gsap.set(buttons, { transition: 'none', autoAlpha: 0, scale: 0.78, y: 12 });

      const intro = gsap.timeline({ onComplete: finish });
      intro.to('.workspace-wipe > span', {
        xPercent: 101, duration: 0.48, stagger: 0.055, ease: 'power3.inOut',
      });
      letters.forEach((letter) => {
        intro.set(letter, { opacity: 1, '--caret': 1 })
          .set(letter, { '--caret': 0 }, '+=0.035');
      });
      intro.to('.classroom-intro p', { opacity: 1, duration: 0.2 }, '-=0.2')
        .to(buttons, {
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
