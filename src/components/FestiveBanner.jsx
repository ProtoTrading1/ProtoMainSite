import gifts from '../assets/festive/gifts.svg';

export default function FestiveBanner() {
  return (
    <section className="festive-banner" aria-labelledby="festive-banner-title">
      <div className="festive-banner__copy">
        <h2 id="festive-banner-title">Stocked for the festive season</h2>
        <p>Gifts, party supplies and homeware for your shelves, all at trade prices.</p>
      </div>
      <img className="festive-banner__gifts" src={gifts} alt="" width="400" height="210" />
    </section>
  );
}
