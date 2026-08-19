import { useState } from 'react';
import { Button } from '../../components/ui/Button.js';

type Slide = {
  title: string;
  body: string;
};

const slides: Slide[] = [
  {
    title: 'Welcome to BeDownloader',
    body: 'Paste Behance project, profile, or moodboard URLs and download every image (and video) in one go.',
  },
  {
    title: 'Choose a download folder',
    body: 'Pick where downloaded files should land. You can change this later in Settings.',
  },
  {
    title: 'Watch it work',
    body: 'The film strip up top and the queue below track every project live — hover a frame to jump to it, and the progress bar shows overall completion.',
  },
  {
    title: 'Tune it to taste',
    body: 'Settings has filename templates, concurrency limits, and your Behance token for adult-content-protected projects — open it any time with Ctrl+,.',
  },
];

// Task 5.11 / §3.4: first-run experience. Shown until the user finishes or
// skips onboarding (persisted as ui.hasSeenOnboarding), independent of
// whether a download folder has already been picked — so re-opening the
// tutorial from Settings always starts at slide 1 regardless of state.
export function WelcomeOverlay({
  onSelectFolder,
  onFinish,
  destination,
}: {
  onSelectFolder: () => void;
  onFinish: () => void;
  destination: string;
}) {
  const [step, setStep] = useState(0);
  const isLast = step === slides.length - 1;
  const isFolderStep = step === 1;
  const slide = slides[step];

  function next() {
    if (isLast) {
      onFinish();
      return;
    }
    setStep((s) => s + 1);
  }

  function back() {
    setStep((s) => Math.max(0, s - 1));
  }

  return (
    <div
      className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-6 p-8 text-center"
      style={{ background: 'var(--bg)' }}
    >
      <div key={step} className="flex max-w-sm flex-col items-center gap-4" style={{ animation: 'fade-slide-in 220ms ease-out' }}>
        <h1
          className="text-2xl font-bold uppercase tracking-wide"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {slide.title}
        </h1>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          {slide.body}
        </p>

        {isFolderStep && (
          <div className="flex flex-col items-center gap-2">
            <Button variant="primary" onClick={onSelectFolder}>
              Choose download folder
            </Button>
            {destination && (
              <span className="text-xs" style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
                {destination}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2" aria-hidden>
        {slides.map((_, i) => (
          <span
            key={i}
            className="h-1.5 w-1.5 rounded-full transition-[background-color] duration-200"
            style={{ background: i === step ? 'var(--signal)' : 'var(--border)' }}
          />
        ))}
      </div>

      <div className="flex items-center gap-3">
        {step > 0 && (
          <Button variant="ghost" onClick={back}>
            Back
          </Button>
        )}
        <Button variant="secondary" onClick={onFinish}>
          Skip
        </Button>
        <Button variant="primary" onClick={next} disabled={isFolderStep && !destination}>
          {isLast ? 'Get started' : 'Next'}
        </Button>
      </div>
    </div>
  );
}
