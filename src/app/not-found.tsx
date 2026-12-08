import Image from 'next/image';
import Link from 'next/link';
import { T } from 'gt-next';

import { ArrowRight, BookOpen, Sparkles } from '@/components/ui/SolidIcons';
import { PRODUCT_BRAND } from '@/lib/productBrand';

import styles from './not-found.module.css';

const SELECTION_HANDLES = Array.from({ length: 8 }, (_, index) => index);

export default function NotFound() {
  return (
    <main className={styles.shell}>
      <a className={styles.skipLink} href='#not-found-content'>
        <T>Skip to content</T>
      </a>

      <div className={styles.page}>
        <header className={styles.header}>
          <Link className={styles.brand} href='/' aria-label='Glyphfield home'>
            <Image
              alt=''
              aria-hidden='true'
              className={styles.brandMark}
              height={30}
              priority
              src={PRODUCT_BRAND.markPath}
              width={30}
            />
            <span>{PRODUCT_BRAND.name}</span>
          </Link>

          <div className={styles.headerActions}>
            <Link aria-label='Open Studio' className={styles.headerStudioLink} href='/studio'>
              <span><T>Open Studio</T></span>
              <ArrowRight aria-hidden='true' />
            </Link>
          </div>
        </header>

        <section className={styles.content} id='not-found-content' aria-labelledby='not-found-title'>
          <div className={styles.copy}>
            <div>
              <h1 id='not-found-title'>
                <T>There is no page at this address.</T>
              </h1>
              <p>
                <T>
                  The link may be old or mistyped. Go back to the home page or open the Studio.
                </T>
              </p>
            </div>

            <div className={styles.actions}>
              <Link className={styles.primaryAction} href='/'>
                <T>Back to Home</T>
                <ArrowRight aria-hidden='true' />
              </Link>
              <Link className={styles.secondaryAction} href='/studio'>
                <Sparkles aria-hidden='true' />
                <T>Open Studio</T>
              </Link>
            </div>

            <Link className={styles.docsLink} href='/docs/getting-started'>
              <BookOpen aria-hidden='true' />
              <T>Read the getting started guide</T>
            </Link>
          </div>

          <div className={styles.artboardRegion} aria-hidden='true'>
            <div className={styles.artboard}>
              <span className={styles.corner} data-corner='top-left' />
              <span className={styles.corner} data-corner='top-right' />
              <span className={styles.corner} data-corner='bottom-left' />
              <span className={styles.corner} data-corner='bottom-right' />

              <div className={styles.selection}>
                <span className={styles.rotationHandle} />
                {SELECTION_HANDLES.map((handle) => (
                  <span className={styles.selectionHandle} data-handle={handle} key={handle} />
                ))}
                <span className={styles.errorCode}>404</span>
                <span className={styles.errorSlash} />
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
