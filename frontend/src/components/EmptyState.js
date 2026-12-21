const EmptyState = ({ icon: Icon, title, children, action }) => (
  <div className="surface flex flex-col items-center px-6 py-12 text-center">
    {Icon && (
      <span className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary text-primary">
        <Icon size={26} aria-hidden="true" />
      </span>
    )}
    <h2 className="title-3">{title}</h2>
    {children && <p className="mt-2 max-w-md leading-7 text-muted-foreground">{children}</p>}
    {action && <div className="mt-6">{action}</div>}
  </div>
);

export default EmptyState;
