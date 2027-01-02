import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import spriteSheet from '../../assets/open-peeps.png';
import { preload } from 'react-dom';

const config = {
  rows: 15,
  cols: 7
};

// UTILS
const randomRange = (min, max) => min + Math.random() * (max - min);
const randomIndex = (array) => randomRange(0, array.length) | 0;
const removeFromArray = (array, i) => array.splice(i, 1)[0];
const removeItemFromArray = (array, item) => removeFromArray(array, array.indexOf(item));
const removeRandomFromArray = (array) => removeFromArray(array, randomIndex(array));
const getRandomFromArray = (array) => array[randomIndex(array) | 0];

// TWEEN FACTORIES
const resetPeep = ({ stage, peep }) => {
  const direction = Math.random() > 0.5 ? 1 : -1;
  // using an ease function to skew random to lower values to help hide that peeps have no legs
  const offsetY = 100 - 250 * gsap.parseEase('power2.in')(Math.random());
  const startY = stage.height - peep.height + offsetY;
  let startX;
  let endX;

  if (direction === 1) {
    startX = -peep.width;
    endX = stage.width;
    peep.scaleX = 1;
  } else {
    startX = stage.width + peep.width;
    endX = 0;
    peep.scaleX = -1;
  }

  peep.x = startX;
  peep.y = startY;
  peep.anchorY = startY;

  return {
    startX,
    startY,
    endX
  };
};

const normalWalk = ({ peep, props }) => {
  const { startX, startY, endX } = props;
  const xDuration = 10;
  const yDuration = 0.25;

  const tl = gsap.timeline();
  tl.timeScale(randomRange(0.5, 1.5));
  tl.to(
    peep,
    {
      duration: xDuration,
      x: endX,
      ease: 'none'
    },
    0
  );
  tl.to(
    peep,
    {
      duration: yDuration,
      repeat: xDuration / yDuration,
      yoyo: true,
      y: startY - 10
    },
    0
  );

  return tl;
};

const walks = [normalWalk];

// CLASSES
class Peep {
  constructor({ image, rect }) {
    this.image = image;
    this.setRect(rect);

    this.x = 0;
    this.y = 0;
    this.anchorY = 0;
    this.scaleX = 1;
    this.walk = null;
  }

  setRect(rect) {
    this.rect = rect;
    this.width = rect[2];
    this.height = rect[3];

    this.drawArgs = [this.image, ...rect, 0, 0, this.width, this.height];
  }

  render(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.scale(this.scaleX, 1);
    ctx.drawImage(...this.drawArgs);
    ctx.restore();
  }
}

export default function SkipperCanvas({ className = '' }) {
  preload(spriteSheet.src, { as: 'image', fetchPriority: 'low' });
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let isMounted = true;
    const stage = {
      width: 0,
      height: 0
    };

    const allPeeps = [];
    const availablePeeps = [];
    const crowd = [];

    const img = document.createElement('img');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible = true;
    let pixelRatio = 1;

    const createPeeps = () => {
      const { rows, cols } = config;
      const { naturalWidth: width, naturalHeight: height } = img;
      const total = rows * cols;
      const rectWidth = width / rows;
      const rectHeight = height / cols;

      for (let i = 0; i < total; i++) {
        allPeeps.push(
          new Peep({
            image: img,
            rect: [
              (i % rows) * rectWidth,
              ((i / rows) | 0) * rectHeight,
              rectWidth,
              rectHeight
            ]
          })
        );
      }
    };

    const addPeepToCrowd = () => {
      if (!availablePeeps.length) return null;
      const peep = removeRandomFromArray(availablePeeps);
      const walk = getRandomFromArray(walks)({
        peep,
        props: resetPeep({
          peep,
          stage
        })
      }).eventCallback('onComplete', () => {
        if (!isMounted) return;
        removePeepFromCrowd(peep);
        addPeepToCrowd();
      });

      peep.walk = walk;
      crowd.push(peep);
      crowd.sort((a, b) => a.anchorY - b.anchorY);
      return peep;
    };

    const removePeepFromCrowd = (peep) => {
      removeItemFromArray(crowd, peep);
      availablePeeps.push(peep);
    };

    const initCrowd = () => {
      const target = Math.min(availablePeeps.length, Math.max(24, Math.ceil(stage.width / 22)));
      while (crowd.length < target && availablePeeps.length) {
        const peep = addPeepToCrowd();
        if (peep && peep.walk) {
          peep.walk.progress(Math.random());
        }
      }
    };

    const resize = () => {
      if (!canvas) return;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      // On mobile the crowd is laid out at double size, then scaled down by CSS.
      const displayScale = canvas.getBoundingClientRect().width / width;
      const ratio = displayScale * Math.min(window.devicePixelRatio || 1, 2);
      if (stage.width === width && stage.height === height && pixelRatio === ratio) return;
      stage.width = width;
      stage.height = height;
      pixelRatio = ratio;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);

      crowd.forEach((peep) => {
        if (peep.walk) peep.walk.kill();
      });

      crowd.length = 0;
      availablePeeps.length = 0;
      availablePeeps.push(...allPeeps);

      initCrowd();
      syncMotion();
      render();
    };

    let lastDraw = -Infinity;
    const render = (time) => {
      if (!isMounted || !ctx || !canvas) return;
      // Keep the decorative crowd at 30 fps even on high refresh displays.
      if (time !== undefined && time - lastDraw < 1 / 30 - 0.001) return;
      lastDraw = time ?? -Infinity;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.scale(pixelRatio, pixelRatio);

      crowd.forEach((peep) => {
        peep.render(ctx);
      });

      ctx.restore();
    };

    const syncMotion = () => {
      const paused = motion.matches || !visible || document.hidden;
      crowd.forEach(peep => peep.walk.paused(paused));
      if (paused) gsap.ticker.remove(render);
      else gsap.ticker.add(render);
    };

    const observer = new ResizeObserver(resize);
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncMotion();
    });
    const init = () => {
      if (!isMounted) return;
      createPeeps();
      resize();
      observer.observe(canvas);
      intersection.observe(canvas);
      motion.addEventListener('change', syncMotion);
      document.addEventListener('visibilitychange', syncMotion);
    };

    img.onload = init;
    img.src = spriteSheet.src || spriteSheet;

    return () => {
      isMounted = false;
      img.onload = null;
      observer.disconnect();
      intersection.disconnect();
      document.removeEventListener('visibilitychange', syncMotion);
      motion.removeEventListener('change', syncMotion);
      gsap.ticker.remove(render);
      crowd.forEach((peep) => {
        if (peep.walk) peep.walk.kill();
      });
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      id="canvas"
      className={className}
      aria-hidden="true"
    />
  );
}
