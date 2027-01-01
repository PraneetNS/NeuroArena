import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three/webgpu';
import { AvatarMotion, disposeAvatarModel, loadAvatarAsset } from '@na/engine';
import { Button } from '@na/ui/components/Button.js';
import { isCalm } from '@na/ui/motion/ease.js';
import { useMessages } from '../interface/settings.js';
import { AVATARS, type AvatarId } from '../avatarPreference.js';
import './characterStudio.css';

type Props = {
  initial: AvatarId;
  onBack: () => void;
  onEnter: (choice: AvatarId) => void;
};

export default function CharacterStudio({ initial, onBack, onEnter }: Props) {
  const { t, language } = useMessages();
  const [choice, setChoice] = useState(initial);
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [leaving, setLeaving] = useState(false);
  const [closeUp, setCloseUp] = useState(false);
  const slot = useRef<HTMLDivElement>(null);
  const play = useRef(false);
  const portrait = useRef(false);
  const selection = useRef(choice);
  const update = useRef<((choice: AvatarId) => void) | null>(null);
  const handoff = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    selection.current = choice;
    update.current?.(choice);
  }, [choice]);
  useEffect(() => () => { if (handoff.current) clearTimeout(handoff.current); }, []);

  useEffect(() => {
    const container = slot.current!;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(29, 1, 0.1, 20);
    const aim = new THREE.Vector3(0, 1.01, 0);
    const key = new THREE.DirectionalLight(0xffead8, 3.2);
    key.position.set(2.2, 4, 4);
    const fill = new THREE.DirectionalLight(0xbacff1, 1.2);
    fill.position.set(-4, 2.5, 3);
    const rim = new THREE.DirectionalLight(0x9ae6ec, 2.4);
    rim.position.set(-1, 3, -4);
    scene.add(key, fill, rim, new THREE.HemisphereLight(0xd2e0ff, 0x161f30, 0.8));
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.71, 0.81, 0.075, 64),
      new THREE.MeshStandardMaterial({ color: 0x172130, metalness: 0.59, roughness: 0.47 }));
    pedestal.position.y = -0.04;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.663, 0.672, 64), new THREE.MeshBasicMaterial({ color: 0x51caca }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.001;
    scene.add(pedestal, ring);
    let disposed = false;
    let request = 0;
    let frame = 0;
    let renderer: THREE.WebGPURenderer | undefined;
    let initialized = false;
    let active: AvatarId | undefined;
    let model: THREE.Group | undefined;
    let mixer: THREE.AnimationMixer | undefined;
    let motion: AvatarMotion | undefined;
    let observer: ResizeObserver | undefined;

    const removeModel = () => {
      if (!model) return;
      mixer?.stopAllAction();
      mixer?.uncacheRoot(model);
      model.removeFromParent();
      disposeAvatarModel(model);
      model = undefined;
    };

    const begin = async () => {
      const render = new THREE.WebGPURenderer({ alpha: true, antialias: true });
      renderer = render;
      render.setClearColor(new THREE.Color(0), 0);
      await render.init();
      if (disposed) { render.dispose(); return; }
      initialized = true;
      render.toneMapping = THREE.ACESFilmicToneMapping;
      render.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      render.domElement.setAttribute('aria-hidden', 'true');
      container.append(render.domElement);
      const resize = () => {
        const width = Math.max(1, container.clientWidth);
        const height = Math.max(1, container.clientHeight);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        render.setSize(width, height, false);
      };
      observer = new ResizeObserver(resize);
      observer.observe(container);
      resize();
      update.current = (id: AvatarId) => {
        if (active === id && model) { request++; setState('ready'); return; }
        const own = ++request;
        setState('loading');
        void loadAvatarAsset(AVATARS[id].model, render).then(asset => {
          if (disposed || request !== own) { disposeAvatarModel(asset.scene); return; }
          removeModel();
          active = id;
          model = asset.scene;
          model.rotation.y = -0.17;
          scene.add(model);
          motion = new AvatarMotion(model);
          mixer = new THREE.AnimationMixer(model);
          const idle = asset.animations.find(clip => clip.name.toLowerCase() === 'idle');
          if (idle) { mixer.clipAction(idle).play(); mixer.update(0); }
          setState('ready');
        }, () => {
          if (!disposed && request === own) { removeModel(); setState('unavailable'); }
        });
      };
      update.current(selection.current);
      let previous = performance.now();
      let approach = 0;
      let crop = 0;
      const draw = (now: number) => {
        frame = requestAnimationFrame(draw);
        if (document.hidden || now - previous < 1000 / 52) return;
        const dt = Math.min(0.07, (now - previous) * .001);
        previous = now;
        const calm = isCalm();
        if (!calm && play.current) approach = Math.min(1, approach + dt * 3.1);
        const targetCrop = portrait.current ? 1 : approach * .72;
        crop = calm ? targetCrop : THREE.MathUtils.lerp(crop, targetCrop, 1 - Math.exp(-dt * 9));
        const head = active === 'female' ? 1.60 : 1.71;
        camera.position.set(
          THREE.MathUtils.lerp(.57, .31, crop),
          THREE.MathUtils.lerp(1.39, head + .042, crop),
          THREE.MathUtils.lerp(Math.max(4.16, 2.18 / camera.aspect), Math.max(1.03, .53 / camera.aspect), crop)
        );
        camera.lookAt(aim.set(0, THREE.MathUtils.lerp(.94, head - .055, crop), 0));
        if (model) {
          model.rotation.y = -.17 - crop * .17 + (calm ? 0 : Math.sin(now * .0007) * (.15 - .075 * crop));
          if (!calm) mixer?.update(dt);
          motion?.update(dt, calm);
        }
        render.render(scene, camera);
      };
      frame = requestAnimationFrame(draw);
    };
    void begin().catch(() => { if (!disposed) setState('unavailable'); });

    return () => {
      disposed = true;
      update.current = null;
      observer?.disconnect();
      cancelAnimationFrame(frame);
      removeModel();
      pedestal.geometry.dispose();
      pedestal.material.dispose();
      ring.geometry.dispose();
      ring.material.dispose();
      renderer?.domElement.remove();
      if (initialized) renderer?.dispose();
    };
  }, []);

  const enter = () => {
    if (play.current) return;
    play.current = true;
    setLeaving(true);
    handoff.current = setTimeout(() => onEnter(choice), isCalm() ? 0 : 350);
  };

  return (
    <main lang={language} className="na-avatar-studio" data-leaving={leaving} onKeyDown={event => {
      if (event.key === 'Escape' && !leaving) { event.preventDefault(); onBack(); }
    }}>
      <section className="na-avatar-panel" aria-labelledby="avatar-title">
        <Button variant="secondary" onClick={onBack} disabled={leaving}>{t('back')}</Button>
        <div>
          <h1 id="avatar-title">{t('chooseCharacter')}</h1>
          <p>{t('chooseCharacterInfo')}</p>
        </div>
        <fieldset disabled={leaving}>
          <legend>{t('explorer')}</legend>
          {(Object.keys(AVATARS) as AvatarId[]).map(id => (
            <label key={id}>
              <input type="radio" name="avatar" value={id} checked={choice === id} autoFocus={initial === id} onChange={() => setChoice(id)} />
              <span><strong>{AVATARS[id].name}</strong><small>{t(`avatar_${id}`)}</small></span>
            </label>
          ))}
        </fieldset>
        <Button variant="secondary" disabled={state !== 'ready' || leaving} aria-pressed={closeUp} onClick={() => {
          portrait.current = !closeUp;
          setCloseUp(!closeUp);
        }}>
          {t(closeUp ? 'fullBody' : 'closeUp')}
        </Button>
        <Button size="lg" variant="primary" onClick={enter} disabled={leaving}>{t('enter')}</Button>
      </section>
      <div className="na-avatar-stage" role="region" aria-label={t('characterPreview', { name: AVATARS[choice].name })}>
        <div className="na-avatar-canvas" ref={slot} />
        {state !== 'ready' && <p role="status">{t(state === 'loading' ? 'characterLoading' : 'characterUnavailable')}</p>}
      </div>
    </main>
  );
}
