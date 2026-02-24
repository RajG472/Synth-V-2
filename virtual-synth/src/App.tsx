import { useState, useEffect, useRef, useCallback } from "react";
import { Toaster } from "sonner";

// Note frequencies in Hz (4th octave)
const NOTE_FREQUENCIES: { [key: string]: number } = {
  'C': 261.63,
  'C#': 277.18,
  'D': 293.66,
  'D#': 311.13,
  'E': 329.63,
  'F': 349.23,
  'F#': 369.99,
  'G': 392.00,
  'G#': 415.30,
  'A': 440.00,
  'A#': 466.16,
  'B': 493.88,
};

// Keyboard mapping
const KEY_TO_NOTE: { [key: string]: string } = {
  'a': 'C',
  'w': 'C#',
  's': 'D',
  'e': 'D#',
  'd': 'E',
  'f': 'F',
  't': 'F#',
  'g': 'G',
  'y': 'G#',
  'h': 'A',
  'u': 'A#',
  'j': 'B',
};

const WAVEFORMS = ['sine', 'triangle', 'sawtooth', 'square'] as const;
type WaveformType = typeof WAVEFORMS[number];

export default function App() {
  const [currentOctave, setCurrentOctave] = useState(4);
  const [waveformIndex, setWaveformIndex] = useState(0);
  const [activeNotes, setActiveNotes] = useState<Set<string>>(new Set());
  const [pressedKeys, setPressedKeys] = useState<Set<string>>(new Set());
  const [audioDisabled, setAudioDisabled] = useState(false);
  
  const audioContextRef = useRef<AudioContext | null>(null);
  const oscillatorsRef = useRef<Map<string, { oscillator: OscillatorNode; gainNode: GainNode }>>(new Map());
  const gainNodeRef = useRef<GainNode | null>(null);

  // Initialize audio context
  useEffect(() => {
    const initAudio = () => {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
        gainNodeRef.current = audioContextRef.current.createGain();
        gainNodeRef.current.gain.setValueAtTime(0.1, audioContextRef.current.currentTime);
        gainNodeRef.current.connect(audioContextRef.current.destination);
      }
    };

    // Initialize on first user interaction
    const handleFirstInteraction = () => {
      initAudio();
      document.removeEventListener('click', handleFirstInteraction);
      document.removeEventListener('keydown', handleFirstInteraction);
    };

    document.addEventListener('click', handleFirstInteraction);
    document.addEventListener('keydown', handleFirstInteraction);

    return () => {
      document.removeEventListener('click', handleFirstInteraction);
      document.removeEventListener('keydown', handleFirstInteraction);
    };
  }, []);

  const getCurrentWaveform = useCallback((): WaveformType => {
    const baseIndex = Math.floor(waveformIndex);
    return WAVEFORMS[baseIndex % WAVEFORMS.length];
  }, [waveformIndex]);

  const killAllAudio = useCallback(() => {
    // Stop all oscillators immediately
    oscillatorsRef.current.forEach(({ oscillator, gainNode }) => {
      try {
        // Immediately cut the gain to 0
        gainNode.gain.cancelScheduledValues(audioContextRef.current!.currentTime);
        gainNode.gain.setValueAtTime(0, audioContextRef.current!.currentTime);
        oscillator.stop();
      } catch (e) {
        // Oscillator might already be stopped
      }
    });
    
    // Clear all oscillators and state
    oscillatorsRef.current.clear();
    setActiveNotes(new Set());
    setPressedKeys(new Set());
    
    // Disable audio temporarily
    setAudioDisabled(true);
    
    // Re-enable audio after a short delay
    setTimeout(() => {
      setAudioDisabled(false);
    }, 100);
  }, []);

  const playNote = useCallback((note: string, octave: number) => {
    if (!audioContextRef.current || !gainNodeRef.current || audioDisabled) return;

    // Resume audio context if it's suspended (required by browsers)
    if (audioContextRef.current.state === 'suspended') {
      audioContextRef.current.resume();
    }

    const frequency = NOTE_FREQUENCIES[note] * Math.pow(2, octave - 4);
    const noteKey = `${note}${octave}`;

    // Stop existing oscillator for this note if it exists
    const existing = oscillatorsRef.current.get(noteKey);
    if (existing) {
      try {
        existing.gainNode.gain.cancelScheduledValues(audioContextRef.current.currentTime);
        existing.gainNode.gain.setValueAtTime(0, audioContextRef.current.currentTime);
        existing.oscillator.stop();
      } catch (e) {
        // Oscillator might already be stopped
      }
      oscillatorsRef.current.delete(noteKey);
    }

    // Create new oscillator and gain node
    const oscillator = audioContextRef.current.createOscillator();
    const noteGain = audioContextRef.current.createGain();

    oscillator.type = getCurrentWaveform();
    oscillator.frequency.setValueAtTime(frequency, audioContextRef.current.currentTime);
    
    // Start with 0 gain and ramp up
    noteGain.gain.setValueAtTime(0, audioContextRef.current.currentTime);
    noteGain.gain.linearRampToValueAtTime(0.1, audioContextRef.current.currentTime + 0.01);

    oscillator.connect(noteGain);
    noteGain.connect(gainNodeRef.current);

    oscillator.start();
    
    // Store both oscillator and gain node for proper cleanup
    oscillatorsRef.current.set(noteKey, { oscillator, gainNode: noteGain });

    setActiveNotes(prev => new Set([...prev, noteKey]));
  }, [getCurrentWaveform, audioDisabled]);

  const stopNote = useCallback((note: string, octave: number) => {
    const noteKey = `${note}${octave}`;
    const existing = oscillatorsRef.current.get(noteKey);

    if (existing && audioContextRef.current) {
      const { oscillator, gainNode } = existing;
      
      // Cancel any scheduled changes and ramp down
      gainNode.gain.cancelScheduledValues(audioContextRef.current.currentTime);
      gainNode.gain.setValueAtTime(gainNode.gain.value, audioContextRef.current.currentTime);
      gainNode.gain.linearRampToValueAtTime(0, audioContextRef.current.currentTime + 0.1);
      
      // Stop the oscillator after the ramp down
      setTimeout(() => {
        try {
          oscillator.stop();
        } catch (e) {
          // Oscillator might already be stopped
        }
        oscillatorsRef.current.delete(noteKey);
      }, 100);
    }

    setActiveNotes(prev => {
      const newSet = new Set(prev);
      newSet.delete(noteKey);
      return newSet;
    });
  }, []);

  // Keyboard event handlers with improved key tracking
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      
      // Prevent key repeat events
      if (event.repeat || pressedKeys.has(key)) return;
      
      setPressedKeys(prev => new Set([...prev, key]));

      if (key === 'z' && currentOctave > 1) {
        setCurrentOctave(prev => prev - 1);
        return;
      }
      
      if (key === 'x' && currentOctave < 7) {
        setCurrentOctave(prev => prev + 1);
        return;
      }

      const note = KEY_TO_NOTE[key];
      if (note) {
        playNote(note, currentOctave);
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      
      // Only process if the key was actually pressed
      if (!pressedKeys.has(key)) return;
      
      setPressedKeys(prev => {
        const newSet = new Set(prev);
        newSet.delete(key);
        return newSet;
      });

      const note = KEY_TO_NOTE[key];
      if (note) {
        stopNote(note, currentOctave);
      }
    };

    // Handle window blur to stop all notes (prevents stuck notes when switching windows)
    const handleBlur = () => {
      // Stop all currently playing notes
      pressedKeys.forEach(key => {
        const note = KEY_TO_NOTE[key];
        if (note) {
          stopNote(note, currentOctave);
        }
      });
      setPressedKeys(new Set());
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [currentOctave, pressedKeys, playNote, stopNote]);

  const handleMouseDown = (note: string) => {
    playNote(note, currentOctave);
  };

  const handleMouseUp = (note: string) => {
    stopNote(note, currentOctave);
  };

  const isNoteActive = (note: string) => {
    return activeNotes.has(`${note}${currentOctave}`);
  };

  const isKeyPressed = (key: string) => {
    return pressedKeys.has(key);
  };

  const getWaveformName = () => {
    const baseIndex = Math.floor(waveformIndex);
    const nextIndex = (baseIndex + 1) % WAVEFORMS.length;
    const progress = waveformIndex - baseIndex;
    
    if (progress < 0.1) {
      return WAVEFORMS[baseIndex];
    } else if (progress > 0.9) {
      return WAVEFORMS[nextIndex];
    } else {
      return `${WAVEFORMS[baseIndex]} → ${WAVEFORMS[nextIndex]}`;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-purple-900 via-blue-900 to-indigo-900">
      {/* Hero Section */}
      <header className="text-center py-16">
        <h1 className="text-6xl font-bold text-white mb-4 tracking-wider">
          VIRTUAL SYNTH
        </h1>
        <div className="w-32 h-1 bg-gradient-to-r from-purple-400 to-blue-400 mx-auto"></div>
      </header>

      {/* Main Synth Section */}
      <main className="flex-1 flex flex-col items-center justify-center px-8 pb-16">
        <div className="bg-black/30 backdrop-blur-sm rounded-2xl p-8 shadow-2xl border border-white/10">
          <h2 className="text-3xl font-bold text-white text-center mb-8">Synth</h2>
          
          {/* Kill Switch */}
          <div className="flex justify-center mb-6">
            <button
              onClick={killAllAudio}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-lg border-2 border-red-500 transition-all duration-150 shadow-lg hover:shadow-red-500/25 active:scale-95"
            >
              🔇 Kill Switch
            </button>
          </div>
          
          {/* Octave Display */}
          <div className="text-center mb-6">
            <span className="text-white text-lg">Octave: {currentOctave}</span>
            <div className="text-sm text-gray-300 mt-1">
              Press Z/X to change octaves
            </div>
          </div>

          {/* Virtual Keyboard */}
          <div className="relative mb-8 flex justify-center">
            <div className="relative">
              {/* White Keys */}
              <div className="flex">
                {['C', 'D', 'E', 'F', 'G', 'A', 'B'].map((note) => (
                  <button
                    key={note}
                    className={`w-12 h-32 border-2 border-gray-400 transition-all duration-75 ${
                      isNoteActive(note)
                        ? 'bg-blue-400 border-blue-300 shadow-lg shadow-blue-400/50'
                        : 'bg-white hover:bg-gray-100'
                    } ${
                      isKeyPressed(Object.keys(KEY_TO_NOTE).find(k => KEY_TO_NOTE[k] === note) || '')
                        ? 'transform scale-95'
                        : ''
                    } ${
                      note === 'C' ? 'rounded-bl-lg' : note === 'B' ? 'rounded-br-lg' : ''
                    }`}
                    style={{
                      borderRadius: note === 'C' ? '0 0 0 8px' : note === 'B' ? '0 0 8px 0' : '0 0 0 0'
                    }}
                    onMouseDown={() => handleMouseDown(note)}
                    onMouseUp={() => handleMouseUp(note)}
                    onMouseLeave={() => handleMouseUp(note)}
                  >
                    <span className="text-xs text-gray-600 flex items-end justify-center h-full pb-2">
                      {Object.keys(KEY_TO_NOTE).find(k => KEY_TO_NOTE[k] === note)?.toUpperCase()}
                    </span>
                  </button>
                ))}
              </div>

              {/* Black Keys - Fixed positioning */}
              <div className="absolute top-0 flex">
                {/* C# - positioned between C and D */}
                <button
                  className={`w-8 h-20 rounded-b-lg border border-gray-600 transition-all duration-75 ${
                    isNoteActive('C#')
                      ? 'bg-purple-500 border-purple-400 shadow-lg shadow-purple-400/50'
                      : 'bg-gray-800 hover:bg-gray-700'
                  } ${
                    isKeyPressed('w') ? 'transform scale-95' : ''
                  }`}
                  style={{ marginLeft: '32px' }}
                  onMouseDown={() => handleMouseDown('C#')}
                  onMouseUp={() => handleMouseUp('C#')}
                  onMouseLeave={() => handleMouseUp('C#')}
                >
                  <span className="text-xs text-white flex items-end justify-center h-full pb-1">W</span>
                </button>

                {/* D# - positioned between D and E */}
                <button
                  className={`w-8 h-20 rounded-b-lg border border-gray-600 transition-all duration-75 ${
                    isNoteActive('D#')
                      ? 'bg-purple-500 border-purple-400 shadow-lg shadow-purple-400/50'
                      : 'bg-gray-800 hover:bg-gray-700'
                  } ${
                    isKeyPressed('e') ? 'transform scale-95' : ''
                  }`}
                  style={{ marginLeft: '16px' }}
                  onMouseDown={() => handleMouseDown('D#')}
                  onMouseUp={() => handleMouseUp('D#')}
                  onMouseLeave={() => handleMouseUp('D#')}
                >
                  <span className="text-xs text-white flex items-end justify-center h-full pb-1">E</span>
                </button>

                {/* Gap for E-F (no black key) */}
                <div style={{ width: '48px' }}></div>

                {/* F# - positioned between F and G (FIXED) */}
                <button
                  className={`w-8 h-20 rounded-b-lg border border-gray-600 transition-all duration-75 ${
                    isNoteActive('F#')
                      ? 'bg-purple-500 border-purple-400 shadow-lg shadow-purple-400/50'
                      : 'bg-gray-800 hover:bg-gray-700'
                  } ${
                    isKeyPressed('t') ? 'transform scale-95' : ''
                  }`}
                  style={{ marginLeft: '16px' }}
                  onMouseDown={() => handleMouseDown('F#')}
                  onMouseUp={() => handleMouseUp('F#')}
                  onMouseLeave={() => handleMouseUp('F#')}
                >
                  <span className="text-xs text-white flex items-end justify-center h-full pb-1">T</span>
                </button>

                {/* G# - positioned between G and A (FIXED) */}
                <button
                  className={`w-8 h-20 rounded-b-lg border border-gray-600 transition-all duration-75 ${
                    isNoteActive('G#')
                      ? 'bg-purple-500 border-purple-400 shadow-lg shadow-purple-400/50'
                      : 'bg-gray-800 hover:bg-gray-700'
                  } ${
                    isKeyPressed('y') ? 'transform scale-95' : ''
                  }`}
                  style={{ marginLeft: '16px' }}
                  onMouseDown={() => handleMouseDown('G#')}
                  onMouseUp={() => handleMouseUp('G#')}
                  onMouseLeave={() => handleMouseUp('G#')}
                >
                  <span className="text-xs text-white flex items-end justify-center h-full pb-1">Y</span>
                </button>

                {/* A# - positioned between A and B (FIXED) */}
                <button
                  className={`w-8 h-20 rounded-b-lg border border-gray-600 transition-all duration-75 ${
                    isNoteActive('A#')
                      ? 'bg-purple-500 border-purple-400 shadow-lg shadow-purple-400/50'
                      : 'bg-gray-800 hover:bg-gray-700'
                  } ${
                    isKeyPressed('u') ? 'transform scale-95' : ''
                  }`}
                  style={{ marginLeft: '16px' }}
                  onMouseDown={() => handleMouseDown('A#')}
                  onMouseUp={() => handleMouseUp('A#')}
                  onMouseLeave={() => handleMouseUp('A#')}
                >
                  <span className="text-xs text-white flex items-end justify-center h-full pb-1">U</span>
                </button>
              </div>
            </div>
          </div>

          {/* Waveform Selector */}
          <div className="text-center">
            <h3 className="text-xl font-semibold text-white mb-4">Waveform</h3>
            <div className="mb-4">
              <span className="text-lg text-blue-300 font-mono">
                {getWaveformName()}
              </span>
            </div>
            <div className="relative flex flex-col items-center">
              <input
                type="range"
                min="0"
                max={WAVEFORMS.length - 0.01}
                step="0.01"
                value={waveformIndex}
                onChange={(e) => setWaveformIndex(parseFloat(e.target.value))}
                className="w-64 h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer slider"
              />
              <div className="flex justify-between text-xs text-gray-400 mt-2 w-64 mx-auto">
                {WAVEFORMS.map((waveform) => (
                  <span key={waveform} className="capitalize">
                    {waveform}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Instructions */}
        <div className="mt-8 text-center text-gray-300 max-w-2xl">
          <p className="mb-2">
            Use your computer keyboard: A-S-D-F-G-H-J for white keys, W-E-T-Y-U for black keys
          </p>
          <p>Press Z/X to change octaves • Click or drag the slider to morph between waveforms</p>
          <p className="text-sm mt-2 text-red-300">Use the Kill Switch to instantly stop all audio</p>
        </div>
      </main>

      {/* Footer */}
      <footer className="text-center py-8 border-t border-white/10">
        <h3 className="text-2xl font-bold text-white tracking-wider">
          VIRTUAL SYNTH
        </h3>
      </footer>

      <Toaster />
    </div>
  );
}
