import Backdrop from './Backdrop';

/** Band opening every secondary page, over a faded photo. */
const PageHeader = ({ title, children, photo = 'ferry' }) => (
  <header className="relative border-b border-border">
    <Backdrop photo={photo} priority fade="side" />
    <div className="container-page relative py-12 md:py-20">
      <h1 className="title-1 max-w-2xl">{title}</h1>
      {children && <div className="mt-4 max-w-2xl text-base leading-7 text-white/85 sm:text-lg">{children}</div>}
    </div>
  </header>
);

export default PageHeader;
