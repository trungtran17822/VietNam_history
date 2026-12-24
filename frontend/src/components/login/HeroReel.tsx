// The login page's photo reel: heroes of the resistance wars, scrolling sideways (pauses on hover, on focus and with
// its own button; a still, swipeable row under reduced motion). The second copy of the cards only closes the loop and
// is hidden from assistive technology.
import { useState, type CSSProperties } from 'react';
import { Icon } from '../ui';
import { LOGIN_HEROES, WAR_LABELS, heroFullName, heroPhotoUrl, type LoginHero } from '../../lib/login-heroes';

function HeroCard({ hero, index, copy }: { hero: LoginHero; index: number; copy?: boolean }) {
  return (
    <figure className="lg-card" style={{ '--i': index } as CSSProperties} aria-hidden={copy || undefined} data-war={hero.war}>
      <img
        src={heroPhotoUrl(hero.id)}
        alt={copy ? '' : hero.photo.caption}
        width={420}
        height={560}
        loading={index < 3 && !copy ? 'eager' : 'lazy'}
        decoding="async"
        draggable={false}
      />
      <span className="lg-card-year" title={WAR_LABELS[hero.war]}>{hero.year}</span>
      <figcaption>
        <strong className="lg-card-name">{heroFullName(hero)}</strong>
        <span className="lg-card-life">{hero.life}</span>
        <span className="lg-card-deed">{hero.deed}</span>
      </figcaption>
    </figure>
  );
}

export function HeroReel({ onShowCredits }: { onShowCredits: () => void }) {
  const [paused, setPaused] = useState(false);
  return (
    <section className="lg-reel-block" aria-labelledby="lg-reel-title">
      <div className="lg-inset lg-reel-head">
        <h2 id="lg-reel-title" className="lg-rule"><span>Anh hùng thời kháng chiến chống Pháp, chống Mỹ</span></h2>
      </div>
      <div className="lg-reel" data-paused={paused || undefined}>
        <div className="lg-reel-track">
          {LOGIN_HEROES.map((hero, i) => <HeroCard key={hero.id} hero={hero} index={i} />)}
          {LOGIN_HEROES.map((hero, i) => <HeroCard key={`${hero.id}-copy`} hero={hero} index={i} copy />)}
        </div>
      </div>
      <div className="lg-inset lg-reel-foot">
        <button type="button" className="lg-reel-toggle" aria-pressed={paused} onClick={() => setPaused(!paused)}>
          <Icon name={paused ? 'play' : 'pause'} />
          {paused ? 'Chạy tiếp ảnh' : 'Dừng ảnh'}
        </button>
        <button type="button" className="lg-reel-credits" onClick={onShowCredits}>
          <Icon name="info" /> Nguồn ảnh và tư liệu
        </button>
      </div>
    </section>
  );
}

/** Body of the credits dialog: every photo with its author and licence, every fact with its source. */
export function HeroCredits() {
  return (
    <div className="lg-credits">
      <p className="lg-credits-note">
        Ảnh tư liệu và ảnh tượng đài lấy từ Wikimedia Commons, đã cắt khung 3:4. Các mốc trên thẻ đối chiếu với Wikipedia
        tiếng Việt và chưa được chuyên gia duyệt.
      </p>
      <ol>
        {LOGIN_HEROES.map((hero) => (
          <li key={hero.id}>
            <img src={heroPhotoUrl(hero.id)} alt="" width={42} height={56} loading="lazy" />
            <div>
              <strong>{heroFullName(hero)}</strong>
              <span>{hero.photo.caption}.</span>
              <span>
                Ảnh: {hero.photo.author} ·{' '}
                {hero.photo.licenseUrl
                  ? <a href={hero.photo.licenseUrl} target="_blank" rel="noreferrer">{hero.photo.license}</a>
                  : hero.photo.license}{' '}
                · <a href={hero.photo.source} target="_blank" rel="noreferrer">Trang ảnh gốc</a>{' '}
                · <a href={hero.factSource} target="_blank" rel="noreferrer">Nguồn thông tin</a>
              </span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
