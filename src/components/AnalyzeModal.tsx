import { Dialog } from '@base-ui/react/dialog';
import type React from 'react';
import { useRef, useState } from 'react';
import { COPY } from '../copy';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { withBase } from '../base';
import {
  MAX_VIDEO_BYTES,
  imageFileToFrame,
  isVideoFile,
  prefersReducedMotion,
  releaseVideoOnUnmount,
  sampleVideoFrames,
  type VideoFrame,
} from '../media';

const U = COPY.upload;

export interface AnalyzeSubmitPayload {
  filename: string;
  mimeType: string;
  dataUrl: string;
  previewUrl: string;
  /** Local object URL of an uploaded clip, played during the scan; previewUrl/dataUrl hold its still frame. */
  videoUrl?: string;
  /** Evenly spaced frames from the clip; only these are uploaded, never the video itself. */
  frames?: VideoFrame[];
  durationSec?: number | null;
  titleHint: string;
  venue: string;
  note: string;
}

const SAMPLE_FRAMES = [
  {
    id: 'kinetic',
    label: U.sampleInstallation,
    title: 'Kinetic Light Mirror',
    venue: 'Chelsea Media Space',
    note: 'Wall of white particles responds when visitors wave nearby.',
    photoUrl: withBase('/media/work-particle-photo.png'),
  },
  {
    id: 'fluid',
    label: U.sampleFluidWall,
    title: 'Monumental Fluid Alcove',
    venue: 'Daylit Museum Lobby',
    note: 'Bright swirling fluid wall recessed inside a sunlit plaster alcove.',
    photoUrl: withBase('/media/work-moma-photo.png'),
  },
  {
    id: 'scrim',
    label: U.sampleProjection,
    title: 'Translucent Scrim Space',
    venue: 'Darkened Gallery Room',
    note: 'Overhead projection spills painterly trails through hanging mesh.',
    photoUrl: withBase('/media/work-mesh-photo.jpg'),
  },
];

export function AnalyzeModal({
  open,
  onOpenChange,
  onStartStream,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStartStream: (payload: AnalyzeSubmitPayload) => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [filename, setFilename] = useState('');
  const [mimeType, setMimeType] = useState('image/jpeg');
  const [titleHint, setTitleHint] = useState('');
  const [venue, setVenue] = useState('');
  const [note, setNote] = useState('');
  const [video, setVideo] = useState<{ url: string; durationSec: number | null; frames: VideoFrame[] } | null>(null);
  const [readingVideo, setReadingVideo] = useState(false);
  const [photoFrame, setPhotoFrame] = useState<VideoFrame | null>(null);
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [mediaError, setMediaError] = useState('');
  // Object URL of the clip on screen; revoked when it is replaced or the sheet is cancelled.
  const videoUrlRef = useRef<string | null>(null);

  const dropVideo = (revoke = true) => {
    if (revoke && videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
    videoUrlRef.current = null;
    setVideo(null);
  };

  const reset = (keepVideo = false) => {
    dropVideo(!keepVideo);
    setPreviewUrl('');
    setFilename('');
    setTitleHint('');
    setVenue('');
    setNote('');
    setMediaError('');
    setReadingVideo(false);
    setPhotoFrame(null);
    setReadingPhoto(false);
  };

  const handleVideo = async (file: File) => {
    if (file.size > MAX_VIDEO_BYTES) {
      setMediaError(U.videoTooLarge);
      return;
    }
    const url = URL.createObjectURL(file);
    setReadingVideo(true);
    try {
      const sampled = await sampleVideoFrames(url);
      dropVideo();
      setPhotoFrame(null);
      videoUrlRef.current = url;
      setVideo({ url, durationSec: sampled.durationSec, frames: sampled.frames });
      setPreviewUrl(sampled.posterDataUrl);
      setFilename(file.name);
      setMimeType(file.type || 'video/mp4');
    } catch {
      URL.revokeObjectURL(url);
      setMediaError(U.videoUnsupported);
    } finally {
      setReadingVideo(false);
    }
  };

  const handleFile = (file: File) => {
    setMediaError('');
    if (isVideoFile(file)) {
      void handleVideo(file);
      return;
    }
    if (!file.type.startsWith('image/')) return;
    dropVideo();
    setFilename(file.name);
    setMimeType(file.type || 'image/jpeg');
    // The photo is read like a one-frame clip, so it gets the same full report.
    setPhotoFrame(null);
    setReadingPhoto(true);
    void imageFileToFrame(file)
      .then(setPhotoFrame)
      .catch(() => setPhotoFrame(null))
      .finally(() => setReadingPhoto(false));
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPreviewUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const pickSample = (sample: (typeof SAMPLE_FRAMES)[number]) => {
    dropVideo();
    setPhotoFrame(null);
    setMediaError('');
    setPreviewUrl(sample.photoUrl);
    setFilename(`${sample.id}.jpg`);
    setTitleHint(sample.title);
    setVenue(sample.venue);
    setNote(sample.note);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!previewUrl) return;
    onStartStream({
      filename: filename || 'installation-frame.jpg',
      mimeType,
      dataUrl: previewUrl.startsWith('data:') ? previewUrl : '',
      previewUrl,
      videoUrl: video?.url,
      frames: video?.frames || (photoFrame ? [photoFrame] : undefined),
      durationSec: video?.durationSec,
      titleHint,
      venue,
      note,
    });
    // The clip's object URL now belongs to the scan view (App revokes it when the scan ends).
    reset(true);
    onOpenChange(false);
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={next => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="dlg-backdrop modal" />
        <Dialog.Viewport className="dlg-viewport modal">
          <Dialog.Popup className="dlg-popup modal trace-analyze-modal">
            <div className="analyze-head">
              <Dialog.Title className="analyze-title">{U.title}</Dialog.Title>
              <Dialog.Close
                render={props => (
                  <Button
                    {...(props as any)}
                    variant="ghost"
                    size="icon"
                    icon="x"
                    aria-label={COPY.dialog.cancel}
                  />
                )}
              />
            </div>

            <form className="analyze-form" onSubmit={handleSubmit}>
              <div
                className={`analyze-drop ${previewUrl ? 'has-preview' : ''}`}
                onDragOver={e => e.preventDefault()}
                onDrop={e => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleFile(f);
                }}
                onClick={() => fileRef.current?.click()}
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*,video/*"
                  style={{ display: 'none' }}
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) handleFile(f);
                    e.target.value = '';
                  }}
                />
                {previewUrl && !readingVideo ? (
                  <>
                    {video ? (
                      <video
                        ref={releaseVideoOnUnmount}
                        src={video.url}
                        poster={previewUrl}
                        className="analyze-preview-img"
                        muted
                        loop
                        playsInline
                        autoPlay={!prefersReducedMotion()}
                        aria-hidden="true"
                      />
                    ) : (
                      <img src={previewUrl} alt="" className="analyze-preview-img" />
                    )}
                    {video && <span className="analyze-media-chip">{U.videoBadge(video.durationSec)}</span>}
                    <span className="analyze-replace-pill">{U.changePhoto}</span>
                  </>
                ) : (
                  <div className="analyze-drop-empty">
                    <Icon name="camera" />
                    <span>{readingVideo ? U.readingVideo : U.choosePhoto}</span>
                  </div>
                )}
              </div>
              {mediaError && (
                <p className="analyze-media-error" role="alert">
                  {mediaError}
                </p>
              )}

              <div className="analyze-samples">
                <span className="analyze-kicker">{U.quickSampleLabel}</span>
                <div className="analyze-sample-row">
                  {SAMPLE_FRAMES.map(s => (
                    <button
                      key={s.id}
                      type="button"
                      className={`analyze-sample-btn ${titleHint === s.title ? 'is-active' : ''}`}
                      onClick={() => pickSample(s)}
                    >
                      <img src={s.photoUrl} alt="" />
                      <span>{s.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="analyze-fields">
                <label className="analyze-field">
                  <span className="analyze-kicker">{U.fieldTitle}</span>
                  <input
                    type="text"
                    value={titleHint}
                    onChange={e => setTitleHint(e.target.value)}
                    placeholder={U.fieldTitlePlaceholder}
                    className="analyze-input"
                  />
                </label>
                <label className="analyze-field">
                  <span className="analyze-kicker">{U.fieldVenue}</span>
                  <input
                    type="text"
                    value={venue}
                    onChange={e => setVenue(e.target.value)}
                    placeholder={U.fieldVenuePlaceholder}
                    className="analyze-input"
                  />
                </label>
              </div>

              <label className="analyze-field">
                <span className="analyze-kicker">{U.fieldNote}</span>
                <input
                  type="text"
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder={U.fieldNotePlaceholder}
                  className="analyze-input"
                />
              </label>

              <div className="analyze-foot">
                <Dialog.Close render={props => <Button {...(props as any)} variant="ghost" />}>
                  {COPY.dialog.cancel}
                </Dialog.Close>
                <Button type="submit" variant="primary" icon="sparkle" disabled={!previewUrl || readingVideo || readingPhoto}>
                  {U.submit}
                </Button>
              </div>
            </form>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
