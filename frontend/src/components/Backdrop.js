// Written in full so that Tailwind keeps the classes.
const FADES = { down: 'fade-down', side: 'fade-side', card: 'fade-card' };

/**
 * Photo fading into the dark page behind a section. Purely decorative: the
 * parent must be `relative` and its content placed above (`relative` too).
 */
const Backdrop = ({ photo, priority = false, fade = 'down', className = '' }) => (
  <div className={`absolute inset-0 overflow-hidden ${className}`} aria-hidden="true">
    <img
      src={`/photos/${photo}-800.jpg`}
      srcSet={`/photos/${photo}-800.jpg 800w, /photos/${photo}-1600.jpg 1600w`}
      // Phones keep the light file, whatever their pixel density.
      sizes="(max-width: 767px) 260px, 100vw"
      alt=""
      loading={priority ? 'eager' : 'lazy'}
      fetchpriority={priority ? 'high' : 'auto'}
      className="h-full w-full object-cover opacity-80"
    />
    <div className={`absolute inset-0 ${FADES[fade]}`} />
  </div>
);

export default Backdrop;
