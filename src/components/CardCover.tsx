interface CardCoverProps {
  src: string;
  onError: () => void;
}

export function CardCover({ src, onError }: CardCoverProps) {
  return (
    <>
      <img
        className="card-cover-img"
        src={src}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={onError}
      />
      <div className="card-cover-scrim" aria-hidden="true" />
    </>
  );
}
