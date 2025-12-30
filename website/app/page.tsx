import { Button } from '@/components/ui/button';
import Link from 'next/link';
import Image from 'next/image';
import CalendarDemo from '@/components/CalendarDemo';
import WeekDemo from '@/components/WeekDemo';
import DayDemo from '@/components/DayDemo';
import CalendarImportDemo from '@/components/CalendarImportDemo';
import Features from '@/components/Features';
import { ModeToggle } from '@/components/mode-toggle';
import {
  Lock,
  Users,
  Globe,
  ArrowRight,
  Shield,
  Zap,
  RefreshCw,
  CloudOff,
  Server,
} from 'lucide-react';

export default function Home() {
  return (
    <div className='flex min-h-screen flex-col font-sans'>
      {/* Modern Frosted Header */}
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

      <main className='flex-1'>
        {/* Modern Fancy Hero Section */}
        <section className='bg-background relative w-full overflow-hidden py-20 md:py-32 lg:py-48'>
          {/* Animated Background Glows */}
          <div className='animate-blob absolute top-0 -left-4 h-72 w-72 rounded-full bg-indigo-500 opacity-20 blur-3xl filter dark:bg-indigo-600' />
          <div className='animation-delay-2000 animate-blob absolute top-0 -right-4 h-72 w-72 rounded-full bg-purple-500 opacity-20 blur-3xl filter dark:bg-purple-600' />
          <div className='animation-delay-4000 animate-blob absolute -bottom-8 left-20 h-72 w-72 rounded-full bg-pink-500 opacity-20 blur-3xl filter dark:bg-pink-600' />

          <div className='relative container mx-auto px-6 md:px-12 lg:px-20 xl:px-32'>
            <div className='flex flex-col items-center space-y-12 text-center'>
              <div className='flex flex-col items-center space-y-6'>
                <div className='relative mb-4'>
                  <div className='absolute -inset-1 rounded-full bg-gradient-to-r from-indigo-500 via-purple-600 to-pink-600 opacity-20 blur-2xl transition duration-1000' />
                  <Image
                    src='/logo.png'
                    alt='Yawmiya Logo'
                    width={128}
                    height={128}
                    className='relative rounded-3xl shadow-2xl transition-transform hover:scale-105'
                  />
                </div>

                <div className='inline-flex items-center rounded-full border border-indigo-500/20 bg-indigo-500/5 px-3 py-1 text-sm font-medium text-indigo-600 backdrop-blur-sm dark:text-indigo-400'>
                  <Zap className='mr-2 h-4 w-4 fill-current' />
                  <span>The future of scheduling is here</span>
                </div>

                <h1 className='max-w-4xl text-5xl font-extrabold tracking-tight sm:text-6xl md:text-7xl lg:text-8xl/tight'>
                  Absolute Control Over <br />
                  <span className='relative'>
                    <span className='relative z-10 bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 bg-clip-text text-transparent'>
                      Your Time
                    </span>
                    <span className='absolute bottom-2 left-0 h-3 w-full skew-x-12 bg-indigo-500/10 dark:bg-indigo-500/20' />
                  </span>
                </h1>

                <p className='text-muted-foreground mx-auto max-w-[800px] text-lg leading-relaxed md:text-xl'>
                  Yawmiya is a decentralized calendar built on the Nostr
                  protocol. Sovereign identity, private synchronization, and
                  seamless collaboration without the surveillance of big tech.
                </p>

                <div className='flex flex-col gap-4 pt-8 sm:flex-row sm:space-x-4'>
                  <Button
                    asChild
                    size='lg'
                    className='h-14 rounded-full bg-indigo-600 px-8 text-lg font-bold text-white shadow-[0_0_20px_rgba(79,70,229,0.4)] transition-all hover:scale-105 hover:bg-indigo-700 hover:shadow-[0_0_25px_rgba(79,70,229,0.6)]'
                  >
                    <Link href='https://github.com/molk/projects/calendar'>
                      Get Started Now
                    </Link>
                  </Button>
                  <Button
                    variant='outline'
                    size='lg'
                    asChild
                    className='h-14 rounded-full border-2 px-8 text-lg font-semibold backdrop-blur-sm transition-all hover:bg-zinc-50 dark:hover:bg-zinc-900'
                  >
                    <Link href='#showcase'>View Demo</Link>
                  </Button>
                </div>
              </div>

              {/* Enhanced Demo Container with Mobile Merge */}
              <div className='relative mx-auto mt-16 w-full max-w-5xl'>
                <div className='absolute -inset-1 rounded-[2.5rem] bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 opacity-20 blur-xl' />

                {/* Desktop View */}
                <div className='relative z-10 w-full rounded-[2.5rem] border border-white/20 bg-white/40 p-3 shadow-2xl backdrop-blur-2xl transition-transform duration-700 hover:rotate-[0.2deg] md:w-[92%] dark:border-zinc-800/50 dark:bg-black/40'>
                  <div className='overflow-hidden rounded-[2rem] bg-white dark:bg-zinc-950'>
                    <CalendarDemo />
                  </div>
                </div>

                {/* Mobile View - Floating/Overlapping */}
                <div className='absolute -right-4 -bottom-12 z-20 w-[180px] transition-all duration-500 hover:-translate-y-2 sm:w-[220px] md:-right-2 md:bottom-2 lg:w-[280px]'>
                  <div className='relative aspect-[9/18.5] rounded-[2.5rem] border-[6px] border-zinc-900 bg-black shadow-[0_30px_60px_-12px_rgba(0,0,0,0.6)] ring-1 ring-white/20 md:border-[8px] dark:border-zinc-800 dark:ring-zinc-700'>
                    {/* Screen */}
                    <div className='bg-background absolute inset-0 overflow-hidden rounded-[2rem]'>
                      {/* Notch */}
                      <div className='absolute top-0 left-1/2 z-40 h-5 w-20 -translate-x-1/2 rounded-b-xl bg-zinc-900 md:h-6 md:w-24' />

                      {/* Content */}
                      <div className='flex h-full flex-col pt-8 md:pt-10'>
                        <div className='px-4 pb-2 text-left'>
                          <h3 className='text-sm font-bold tracking-tight md:text-lg'>
                            Upcoming
                          </h3>
                          <p className='text-muted-foreground text-[10px] md:text-xs'>
                            Today
                          </p>
                        </div>
                        <div className='scale-[0.8] transition-all hover:scale-90 md:scale-[0.85]'>
                          <DayDemo />
                        </div>

                        {/* Fake Mobile UI Elements */}
                        <div className='mt-auto space-y-2 px-4 pb-6 opacity-40 grayscale md:space-y-3 md:pb-8'>
                          <div className='bg-muted h-10 rounded-xl md:h-12 md:rounded-2xl' />
                          <div className='mx-auto h-1 w-12 rounded-full bg-zinc-800 md:h-1.5 md:w-16' />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Value Proposition - Sovereign Aesthetic */}
        <section className='border-border bg-background relative border-y py-24 md:py-32'>
          <div className='absolute top-1/2 left-1/2 -z-10 h-[500px] w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-500/10 blur-3xl' />

          <div className='container mx-auto px-6 md:px-12 lg:px-20 xl:px-32'>
            <div className='grid items-center gap-16 lg:grid-cols-1'>
              <div className='space-y-10'>
                <div className='space-y-4'>
                  <div className='inline-flex items-center rounded-full border border-indigo-500/20 bg-indigo-500/5 px-3 py-1 text-sm font-medium text-indigo-600 dark:text-indigo-400'>
                    Privacy First
                  </div>
                  <h2 className='text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl'>
                    Your Data. Your Keys. <br />
                    <span className='bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent'>
                      Your Calendar.
                    </span>
                  </h2>
                  <p className='text-muted-foreground max-w-[540px] text-lg leading-relaxed'>
                    Stop feeding big tech with your daily schedule. Yawmiya uses
                    Nostr to ensure that your events are stored in the relays
                    you trust, signed with the keys you own.
                  </p>
                </div>

                <div className='grid gap-4 sm:grid-cols-2'>
                  {[
                    {
                      icon: Shield,
                      title: 'Sovereign Identity',
                      desc: 'Total control over your digital persona.',
                    },
                    {
                      icon: Users,
                      title: 'Universal Standard',
                      desc: 'Full NIP-52 compatibility.',
                    },
                    {
                      icon: Globe,
                      title: 'Global Sync',
                      desc: 'Real-time relay-based updates.',
                    },
                    {
                      icon: Lock,
                      title: 'End-to-End Privacy',
                      desc: 'Encrypted metadata and events.',
                    },
                  ].map((item, i) => (
                    <div
                      key={i}
                      className='group border-border bg-card flex flex-col items-start gap-4 rounded-[2rem] border p-6 transition-all hover:border-indigo-500/30 hover:bg-indigo-500/[0.02]'
                    >
                      <div className='rounded-2xl bg-indigo-500/10 p-3 text-indigo-600 transition-colors group-hover:bg-indigo-600 group-hover:text-white dark:text-indigo-400'>
                        <item.icon className='h-6 w-6' />
                      </div>
                      <div>
                        <h4 className='mb-1 font-bold tracking-tight'>
                          {item.title}
                        </h4>
                        <p className='text-muted-foreground text-sm leading-snug'>
                          {item.desc}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        <Features />

        {/* Views Showcase - Resilient Sync Section */}
        <section
          id='showcase'
          className='relative overflow-hidden bg-zinc-50 py-24 md:py-32 dark:bg-zinc-950'
        >
          <div className='absolute inset-0 z-0 bg-[radial-gradient(circle_at_30%_30%,rgba(79,70,229,0.05),transparent_50%)]' />

          <div className='relative z-10 container mx-auto px-6 md:px-12 lg:px-20 xl:px-32'>
            <div className='grid items-center gap-16 lg:grid-cols-2'>
              <div className='space-y-8'>
                <div className='inline-flex h-14 w-14 items-center justify-center rounded-[1.5rem] bg-indigo-600 text-white shadow-xl shadow-indigo-600/20'>
                  <RefreshCw className='animate-spin-slow h-7 w-7' />
                </div>
                <div className='space-y-4'>
                  <h3 className='text-4xl font-bold tracking-tight sm:text-5xl'>
                    Resilient by Design
                  </h3>
                  <p className='text-muted-foreground text-lg leading-relaxed'>
                    Yawmiya is built for reliability. By syncing your calendar
                    to a local relay, we ensure full functionality even when
                    you&apos;re completely offline. Your data stays with you.
                  </p>
                </div>
                <div className='grid gap-4 sm:grid-cols-2'>
                  <div className='border-border bg-card flex items-center gap-4 rounded-3xl border p-5 shadow-sm transition-all hover:border-indigo-500/20 hover:shadow-md'>
                    <div className='flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-600'>
                      <CloudOff className='h-5 w-5' />
                    </div>
                    <span className='font-bold tracking-tight'>
                      Full Offline Access
                    </span>
                  </div>
                  <div className='border-border bg-card flex items-center gap-4 rounded-3xl border p-5 shadow-sm transition-all hover:border-emerald-500/20 hover:shadow-md'>
                    <div className='flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600'>
                      <Server className='h-5 w-5' />
                    </div>
                    <span className='font-bold tracking-tight'>
                      Local Relay Support
                    </span>
                  </div>
                </div>
              </div>
              <div className='relative'>
                <div className='absolute -inset-6 rounded-[3.5rem] bg-indigo-500/10 blur-3xl' />
                <div className='relative overflow-hidden rounded-[2.5rem] border border-white/20 bg-white/40 p-2 shadow-2xl backdrop-blur-xl dark:border-zinc-800/50 dark:bg-black/40'>
                  <div className='overflow-hidden rounded-[2rem] bg-white dark:bg-zinc-950'>
                    <WeekDemo />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Collaborative & Sovereign Section */}
        <section className='bg-background py-24 md:py-32'>
          <div className='container mx-auto px-6 md:px-12 lg:px-20 xl:px-32'>
            <CalendarImportDemo />
          </div>
        </section>

        {/* CTA Section */}
        <section className='bg-background relative w-full overflow-hidden py-24 md:py-32'>
          <div className='container mx-auto px-6 md:px-12 lg:px-20 xl:px-32'>
            <div className='bg-card relative flex flex-col items-center gap-8 overflow-hidden rounded-[3rem] border border-indigo-500/20 px-6 py-20 text-center shadow-2xl md:px-12'>
              {/* Background decoration for CTA */}
              <div className='absolute -top-24 -right-24 h-64 w-64 rounded-full bg-indigo-500/10 blur-3xl' />
              <div className='absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-purple-500/10 blur-3xl' />

              <div className='relative z-10 space-y-6'>
                <h2 className='text-4xl font-extrabold tracking-tight sm:text-5xl md:text-6xl'>
                  Ready to reclaim <br />
                  <span className='bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent'>
                    your schedule?
                  </span>
                </h2>
                <p className='text-muted-foreground mx-auto max-w-[700px] text-lg'>
                  Join the decentralized revolution. Open source, transparent,
                  and forever free. Take the first step towards true time
                  sovereignty.
                </p>
                <div className='pt-6'>
                  <Button
                    asChild
                    size='lg'
                    className='h-16 rounded-full bg-indigo-600 px-10 text-xl font-bold text-white shadow-[0_0_20px_rgba(79,70,229,0.3)] transition-all hover:scale-105 hover:bg-indigo-700'
                  >
                    <Link href='https://github.com/molk/projects/calendar'>
                      Get Started Now <ArrowRight className='ml-2 h-6 w-6' />
                    </Link>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className='border-border bg-card border-t py-16'>
        <div className='container mx-auto px-6 md:px-12 lg:px-20 xl:px-32'>
          <div className='flex flex-col items-start justify-between gap-8 sm:flex-row'>
            <div className='flex flex-col gap-4'>
              <Link className='flex items-center gap-2' href='/'>
                <Image
                  src='/logo.png'
                  alt='Yawmiya Logo'
                  width={40}
                  height={40}
                />
                <span className='text-2xl font-bold tracking-wider uppercase'>
                  Yawmiya
                </span>
              </Link>
              <p className='text-muted-foreground max-w-xs text-sm'>
                Sovereign time management built on the Nostr protocol. Own your
                data, your schedule, and your life.
              </p>
              <p className='text-muted-foreground text-xs font-medium tracking-widest uppercase'>
                © 2025 The People. Built on Nostr.
              </p>
            </div>

            <div className='grid grid-cols-2 gap-12 sm:grid-cols-3'>
              <div className='flex flex-col gap-4'>
                <h4 className='text-xs font-bold tracking-widest uppercase'>
                  Product
                </h4>
                <Link
                  className='text-muted-foreground hover:text-foreground text-sm transition-colors'
                  href='/privacy'
                >
                  Privacy
                </Link>
                <Link
                  className='text-muted-foreground hover:text-foreground text-sm transition-colors'
                  href='#features'
                >
                  Features
                </Link>
                <Link
                  className='text-muted-foreground hover:text-foreground text-sm transition-colors'
                  href='#showcase'
                >
                  Showcase
                </Link>
              </div>
              <div className='flex flex-col gap-4'>
                <h4 className='text-xs font-bold tracking-widest uppercase'>
                  Resources
                </h4>
                <Link
                  className='text-muted-foreground hover:text-foreground text-sm transition-colors'
                  href='https://github.com/9qeklajc/yawmiya.git'
                >
                  Source Code
                </Link>
              </div>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
