/**
 * Character Development & Animation Inspection Modal.
 * Dev Route: /#/character-dev
 * 
 * Features:
 * - Rig specifications: CC0 Skinned Model (Quaternius), 2,908 tris, 29 bones
 * - Real-time animation switcher with smooth cross-fading:
 *   idle, walk, run, jump, land, gather, turn_in_place, wave, duck, death, hitreact
 * - Playback speed rate controller (0.1x to 2.5x)
 * - Speed-matched Foot IK ground-conforming toggle
 * - Verlet scarf wind reaction slider
 * - Lantern point light intensity controller
 */

import React, { useState, useEffect } from 'react';
import { Player } from '@na/engine';
import { Button } from '../components/Button.js';
import { Badge } from '../components/Badge.js';

export interface CharacterDevModalProps {
  isOpen: boolean;
  onClose: () => void;
  player: Player | null;
}

export const CharacterDevModal: React.FC<CharacterDevModalProps> = ({
  isOpen,
  onClose,
  player
}) => {
  const [activeAnim, setActiveAnim] = useState<string>('idle');
  const [playbackSpeed, setPlaybackSpeedState] = useState<number>(1.0);
  const [footIKEnabled, setFootIKEnabledState] = useState<boolean>(true);
  const [scarfWind, setScarfWindState] = useState<number>(1.0);
  const [lanternIntensity, setLanternIntensityState] = useState<number>(2.2);

  useEffect(() => {
    if (player) {
      setActiveAnim(player.activeAnimName || 'idle');
      setFootIKEnabledState(player.isFootIKEnabled);
      setPlaybackSpeedState(player.playbackSpeed);
      setScarfWindState(player.scarfWindStrength);
      if (player.lanternLight) {
        setLanternIntensityState(player.lanternLight.intensity);
      }
    }
  }, [player, isOpen]);

  if (!isOpen) return null;

  const animationList = [
    { id: 'idle', label: 'Idle', group: 'Locomotion' },
    { id: 'walk', label: 'Walk', group: 'Locomotion' },
    { id: 'run', label: 'Run', group: 'Locomotion' },
    { id: 'jump', label: 'Jump', group: 'Airborne' },
    { id: 'land', label: 'Land', group: 'Airborne' },
    { id: 'gather', label: 'Gather / Punch', group: 'Actions' },
    { id: 'turn_in_place', label: 'Turn in Place', group: 'Locomotion' },
    { id: 'wave', label: 'Wave', group: 'Emotes' },
    { id: 'duck', label: 'Duck / Crouch', group: 'Actions' },
    { id: 'hitreact', label: 'Hit React', group: 'Combat' },
    { id: 'death', label: 'Collapse', group: 'Combat' }
  ];

  const handlePlayAnimation = (animId: string) => {
    if (player) {
      player.playAnimation(animId, 0.2);
      setActiveAnim(animId);
    }
  };

  const handleSpeedChange = (newSpeed: number) => {
    setPlaybackSpeedState(newSpeed);
    if (player) {
      player.setPlaybackSpeed(newSpeed);
    }
  };

  const handleToggleFootIK = () => {
    const nextVal = !footIKEnabled;
    setFootIKEnabledState(nextVal);
    if (player) {
      player.setFootIKEnabled(nextVal);
    }
  };

  const handleScarfWindChange = (newWind: number) => {
    setScarfWindState(newWind);
    if (player) {
      player.scarfWindStrength = newWind;
    }
  };

  const handleLanternIntensityChange = (newIntensity: number) => {
    setLanternIntensityState(newIntensity);
    if (player && player.lanternLight) {
      player.lanternLight.intensity = newIntensity;
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'var(--na-overlay)',
        backdropFilter: 'blur(8px)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--na-space-5)',
        color: 'var(--na-text)',
        fontFamily: 'var(--na-font-ui)'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '860px',
          maxHeight: '90vh',
          backgroundColor: 'var(--na-ink)',
          border: '1px solid var(--na-line)',
          borderRadius: 'var(--na-radius-lg)',
          boxShadow: 'var(--na-elevation-3)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: 'var(--na-space-4) var(--na-space-6)',
            borderBottom: '1px solid var(--na-line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'var(--na-surface)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--na-space-3)' }}>
            <span style={{ fontSize: 'var(--na-text-xl)' }}>🧙</span>
            <div>
              <h2
                style={{
                  margin: 0,
                  fontSize: 'var(--na-text-lg)',
                  fontFamily: 'var(--na-font-display)',
                  fontWeight: 600,
                  letterSpacing: '0.02em',
                  color: 'var(--na-text)'
                }}
              >
                Character Studio & Blend Tree
              </h2>
              <p style={{ margin: 0, fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>
                Quaternius CC0 Rigged Scholar • AnimationMixer & Speed-Matched Foot IK
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--na-space-2)' }}>
            <Badge variant="success">CC0 Public Domain</Badge>
            <Badge variant="neutral">2,908 Tris</Badge>
            <Badge variant="neutral">29 Bones</Badge>
            <Button size="sm" variant="ghost" onClick={onClose}>
              ✕
            </Button>
          </div>
        </div>

        {/* Body Content */}
        <div
          style={{
            padding: '24px 28px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '24px'
          }}
        >
          {/* Rig Metadata Banner */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: '12px',
              backgroundColor: 'var(--na-line)',
              padding: '16px',
              borderRadius: 'var(--na-radius-lg)',
              border: '1px solid #334155'
            }}
          >
            <div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>
                Geometry Budget
              </div>
              <div style={{ fontSize: 'var(--na-text-base)', fontWeight: 600, color: 'var(--na-accent)' }}>
                2,908 / 10,000 tris
              </div>
            </div>
            <div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>
                Skeleton Joints
              </div>
              <div style={{ fontSize: 'var(--na-text-base)', fontWeight: 600, color: 'var(--na-accent)' }}>
                29 / 60 bones
              </div>
            </div>
            <div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>
                Payload Size
              </div>
              <div style={{ fontSize: 'var(--na-text-base)', fontWeight: 600, color: 'var(--na-warning)' }}>
                453 KB glTF Binary
              </div>
            </div>
            <div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>
                Active State
              </div>
              <div style={{ fontSize: 'var(--na-text-base)', fontWeight: 600, color: 'var(--na-success)' }}>
                {activeAnim.toUpperCase()}
              </div>
            </div>
          </div>

          {/* Animation Actions Grid */}
          <div>
            <h3
              style={{
                fontSize: 'var(--na-text-base)',
                fontWeight: 600,
                color: 'var(--na-text-secondary)',
                marginBottom: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <span>🎬</span> Animation Clips (Cross-Fade Blend Tree)
            </h3>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
                gap: '10px'
              }}
            >
              {animationList.map((anim) => {
                const isActive = activeAnim === anim.id;
                return (
                  <button
                    key={anim.id}
                    onClick={() => handlePlayAnimation(anim.id)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      padding: '12px 14px',
                      borderRadius: 'var(--na-radius-lg)',
                      border: isActive ? '1px solid #38bdf8' : '1px solid #334155',
                      backgroundColor: isActive ? 'rgba(56, 189, 248, 0.15)' : '#1e293b',
                      color: isActive ? '#38bdf8' : '#e2e8f0',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      textAlign: 'left'
                    }}
                  >
                    <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>
                      {anim.group}
                    </span>
                    <span style={{ fontSize: 'var(--na-text-base)', fontWeight: 600, marginTop: '2px' }}>
                      {anim.label}
                    </span>
                    {isActive && (
                      <span
                        style={{
                          fontSize: 'var(--na-text-xs)',
                          color: 'var(--na-accent)',
                          marginTop: '4px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                      >
                        ● Active Action
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tuning Sliders & IK Controls */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, 1fr)',
              gap: '16px',
              backgroundColor: '#161f30',
              padding: '18px',
              borderRadius: 'var(--na-radius-lg)',
              border: '1px solid #1e293b'
            }}
          >
            {/* Speed Matching & Foot IK */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 'var(--na-text-sm)',
                    marginBottom: '6px'
                  }}
                >
                  <span style={{ color: 'var(--na-text-secondary)' }}>Animation Time Scale</span>
                  <span style={{ color: 'var(--na-accent)', fontWeight: 600 }}>{playbackSpeed.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="2.5"
                  step="0.05"
                  value={playbackSpeed}
                  onChange={(e) => handleSpeedChange(parseFloat(e.target.value))}
                  style={{ width: '100%', accentColor: '#38bdf8' }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontSize: 'var(--na-text-sm)', fontWeight: 600, color: 'var(--na-text)' }}>
                    CPU Terrain Foot IK
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>
                    Speed-matched ankle height & slope conform
                  </div>
                </div>
                <Button
                  size="sm"
                  variant={footIKEnabled ? 'primary' : 'secondary'}
                  onClick={handleToggleFootIK}
                >
                  {footIKEnabled ? 'IK Enabled' : 'Disabled'}
                </Button>
              </div>
            </div>

            {/* Scarf & Carried Lantern */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 'var(--na-text-sm)',
                    marginBottom: '6px'
                  }}
                >
                  <span style={{ color: 'var(--na-text-secondary)' }}>Verlet Scarf Wind Drag</span>
                  <span style={{ color: 'var(--na-warning)', fontWeight: 600 }}>{scarfWind.toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min="0.0"
                  max="3.0"
                  step="0.1"
                  value={scarfWind}
                  onChange={(e) => handleScarfWindChange(parseFloat(e.target.value))}
                  style={{ width: '100%', accentColor: '#f59e0b' }}
                />
              </div>

              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 'var(--na-text-sm)',
                    marginBottom: '6px'
                  }}
                >
                  <span style={{ color: 'var(--na-text-secondary)' }}>Hand Lantern Amber Light</span>
                  <span style={{ color: 'var(--na-warning)', fontWeight: 600 }}>{lanternIntensity.toFixed(1)} lm</span>
                </div>
                <input
                  type="range"
                  min="0.0"
                  max="5.0"
                  step="0.2"
                  value={lanternIntensity}
                  onChange={(e) => handleLanternIntensityChange(parseFloat(e.target.value))}
                  style={{ width: '100%', accentColor: '#f59e0b' }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '16px 28px',
            borderTop: '1px solid #1e293b',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: '#090d16'
          }}
        >
          <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>
            Route: <code style={{ color: 'var(--na-muted)' }}>/#/character-dev</code> • Fully Integrated with Third-Person Camera
          </div>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
};
