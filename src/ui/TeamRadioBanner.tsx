import React, { useEffect, useState } from 'react';
import { Radio } from 'lucide-react';
import { RadioMessage } from '../simulation/RaceDirector';

interface TeamRadioBannerProps {
  message: RadioMessage | null;
  speechEnabled?: boolean;
  muted?: boolean;
}

export const TeamRadioBanner: React.FC<TeamRadioBannerProps> = ({
  message,
  speechEnabled = false,
  muted = false,
}) => {
  const [visibleSeq, setVisibleSeq] = useState(0);

  useEffect(() => {
    if (!message || message.seq <= 0) return;
    setVisibleSeq(message.seq);
    if (
      speechEnabled &&
      !muted &&
      typeof window !== 'undefined' &&
      'speechSynthesis' in window
    ) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(message.text);
        utter.rate = 1.08;
        utter.pitch = message.sender === 'RACE_CONTROL' ? 0.92 : 1.0;
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore restricted Web Speech calls
      }
    }
    const timer = window.setTimeout(() => {
      setVisibleSeq((cur) => (cur === message.seq ? 0 : cur));
    }, 4200);
    return () => window.clearTimeout(timer);
  }, [message, speechEnabled, muted]);

  if (!message || visibleSeq !== message.seq) return null;

  const badgeCls =
    message.sender === 'RACE_CONTROL'
      ? 'bg-amber-400 text-[#111827]'
      : message.sender === 'DRIVER'
        ? 'bg-emerald-500 text-white'
        : 'bg-sky-500 text-white';

  const senderLabel =
    message.sender === 'RACE_CONTROL'
      ? 'RACE CONTROL'
      : message.sender === 'DRIVER'
        ? 'DRIVER RADIO'
        : 'RACE ENGINEER';

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none max-w-[340px] rounded-2xl bg-[#090d16]/92 border border-white/18 px-3.5 py-2 shadow-2xl text-white backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2 mb-0.5">
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold tracking-wider ${badgeCls}`}>
          <Radio className="w-3 h-3" />
          <span>{senderLabel}</span>
        </span>
        <span className="text-[9.5px] font-mono-tabular text-white/60">TEAM RADIO</span>
      </div>
      <div className="text-[12px] font-medium leading-snug text-white/95">
        “{message.text}”
      </div>
    </div>
  );
};
