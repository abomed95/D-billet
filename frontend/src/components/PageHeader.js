/** Navy band opening every secondary page, with an optional illustration. */
const PageHeader = ({ title, children, illustration }) => (
  <header className="on-navy relative overflow-hidden bg-navy text-white">
    <div className={`container-page grid items-center gap-8 py-10 md:py-14 ${illustration ? 'md:grid-cols-[1.2fr_0.8fr]' : ''}`}>
      <div>
        <h1 className="title-1">{title}</h1>
        {children && <div className="mt-4 max-w-2xl text-base leading-7 text-white/80 sm:text-lg">{children}</div>}
      </div>
      {illustration && (
        <img
          src={`/illustrations/${illustration}.svg`}
          alt=""
          width="480"
          height="300"
          className="hidden w-full rounded-2xl md:block"
        />
      )}
    </div>
  </header>
);

export default PageHeader;
