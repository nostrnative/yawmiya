import Link from 'next/link';
import Image from 'next/image';
import { ModeToggle } from '@/components/mode-toggle';
import { Shield, Lock, EyeOff, Key, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function PrivacyPage() {
  return (
    <div className='flex min-h-screen flex-col font-sans'>
      <header className='bg-background/70 sticky top-0 z-50 border-b backdrop-blur-xl'>
        <div className='container mx-auto flex h-16 items-center px-6 md:px-12 lg:px-20 xl:px-32'>
          <Link className='flex items-center justify-center gap-2' href='/'>
            <Image src='/logo.png' alt='Yawmiya Logo' width={32} height={32} />
            <span className='text-xl font-bold tracking-wider uppercase'>
              Yawmiya
            </span>
          </Link>
          <div className='ml-auto flex items-center gap-4'>
            <ModeToggle />
          </div>
        </div>
      </header>

      <main className='flex-1 py-20'>
        <div className='container mx-auto px-6 md:px-12 lg:px-20 xl:px-32'>
          <Button variant='ghost' asChild className='mb-8 -ml-4 gap-2'>
            <Link href='/'>
              <ArrowLeft className='h-4 w-4' />
              Back to Home
            </Link>
          </Button>

          <div className='max-w-3xl space-y-12'>
            <section className='space-y-6'>
              <h1 className='text-4xl font-extrabold tracking-tight sm:text-5xl md:text-6xl'>
                Privacy{' '}
                <span className='bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent'>
                  Policy
                </span>
              </h1>
              <p className='text-muted-foreground text-xl leading-relaxed'>
                At Yawmiya, privacy isn't a policy—it's the architecture.
                Because we are built on the decentralized Nostr protocol, we
                simply cannot collect your data.
              </p>
            </section>

            <section className='grid gap-12'>
              <div className='flex gap-6'>
                <div className='flex-shrink-0'>
                  <div className='inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-600'>
                    <EyeOff className='h-6 w-6' />
                  </div>
                </div>
                <div className='space-y-2'>
                  <h3 className='text-2xl font-bold'>Zero Tracking</h3>
                  <p className='text-muted-foreground text-lg leading-relaxed'>
                    We do not use cookies, analytics, or trackers. We don't know
                    who you are, when you use the app, or what your schedule
                    looks like.
                  </p>
                </div>
              </div>

              <div className='flex gap-6'>
                <div className='flex-shrink-0'>
                  <div className='inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-500/10 text-purple-600'>
                    <Key className='h-6 w-6' />
                  </div>
                </div>
                <div className='space-y-2'>
                  <h3 className='text-2xl font-bold'>Your Keys, Your Data</h3>
                  <p className='text-muted-foreground text-lg leading-relaxed'>
                    Your calendar events are cryptographically signed by your
                    private key. Only you (and those you choose to share with)
                    have the authority over your data.
                  </p>
                </div>
              </div>

              <div className='flex gap-6'>
                <div className='flex-shrink-0'>
                  <div className='inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600'>
                    <Lock className='h-6 w-6' />
                  </div>
                </div>
                <div className='space-y-2'>
                  <h3 className='text-2xl font-bold'>End-to-End Encryption</h3>
                  <p className='text-muted-foreground text-lg leading-relaxed'>
                    Private events use Nostr's native encryption standards,
                    ensuring that even the relays facilitating the transfer
                    cannot read your content.
                  </p>
                </div>
              </div>
            </section>

            <section className='space-y-4 border-t pt-12'>
              <h2 className='text-2xl font-bold'>Relay Transparency</h2>
              <p className='text-muted-foreground leading-relaxed'>
                When you publish an event, it is sent to the Nostr relays you
                have configured. These relays are third-party services. We
                recommend using relays that respect your privacy or hosting your
                own for absolute certainty.
              </p>
            </section>
          </div>
        </div>
      </main>

      <footer className='border-t py-12'>
        <div className='container mx-auto px-6 md:px-12 lg:px-20 xl:px-32'>
          <p className='text-muted-foreground text-sm'>
            © 2025 Yawmiya. Built for privacy.
          </p>
        </div>
      </footer>
    </div>
  );
}
