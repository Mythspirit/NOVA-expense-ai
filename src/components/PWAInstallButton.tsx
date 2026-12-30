import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`glass-row inline-flex items-center justify-center gap-1.5 rounded-full font-medium text-white hover:bg-white/25 transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'h-8 px-3 text-xs' : 'w-full px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        Install App
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`glass-row inline-flex items-center justify-center gap-1.5 rounded-full font-medium text-white/95 hover:bg-white/25 hover:text-white transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'h-8 px-3 text-xs' : 'w-full px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="h-3.5 w-3.5 shrink-0 theme-accent-text" />
        {isIOS ? 'Install on iPhone' : 'Install on phone'}
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="glass-notch w-full max-w-sm rounded-3xl p-6 text-white space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/15 pb-3">
              <h2 id="pwa-guide-title" className="font-display text-base font-semibold">
                Install NOVA offline
              </h2>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-full p-1 text-white/75 hover:bg-white/15 hover:text-white"
                aria-label="Close install guide"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-sm text-white/90 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-mono theme-accent-text">1.</span>
                  <span>
                    Tap the <Share className="inline h-3.5 w-3.5 mx-0.5 theme-accent-text" /> <strong>Share</strong> button in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono theme-accent-text">2.</span>
                  <span>Scroll down and tap <strong>Add to Home Screen</strong>.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono theme-accent-text">3.</span>
                  <span>Tap <strong>Add</strong> — NOVA will open fullscreen and work offline too.</span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-sm text-white/90 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-mono theme-accent-text">1.</span>
                  <span>Open NOVA’s published link in Chrome or Edge on your phone.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono theme-accent-text">2.</span>
                  <span>Tap the menu button (<strong>⋮</strong>) and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono theme-accent-text">3.</span>
                  <span>Once opened online once, NOVA caches everything so you can log expenses and review weeks offline anytime.</span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full rounded-full bg-white py-2.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
