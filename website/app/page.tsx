import { Button } from '@/components/ui/button';
import Link from 'next/link';
import Image from 'next/image';
import CalendarDemo from '@/components/CalendarDemo';
import WeekDemo from '@/components/WeekDemo';
import DayDemo from '@/components/DayDemo';
import { Lock, Users, Globe, Smartphone, ArrowRight } from 'lucide-react';

export default function Home() {
  return (
    <div className='flex min-h-screen flex-col font-sans'>
      {/* Modern Frosted Header */}
      <header className='bg-background/70 sticky top-0 z-50 flex h-14 items-center border-b px-4 backdrop-blur-xl lg:px-6'>
        <Link className='flex items-center justify-center gap-2' href='/'>
          <Image src='/logo.png' alt='Yawmiya Logo' width={32} height={32} />
          <span className='text-xl font-bold tracking-wider uppercase'>
            Yawmiya
          </span>
        </Link>
        <nav className='ml-auto flex gap-4 sm:gap-6'>
          <Link
            className='text-sm font-medium underline-offset-4 hover:underline'
            href='#features'
          >
            Features
          </Link>
          <Link
            className='text-sm font-medium underline-offset-4 hover:underline'
            href='/status'
          >
            Status
          </Link>
        </nav>
      </header>

      <main className='flex-1'>
        {/* Hero Section - Resonant Stark Style */}
        <section className='w-full border-b border-zinc-200 bg-zinc-50 py-12 md:py-24 lg:py-32 xl:py-48 dark:border-zinc-800 dark:bg-zinc-950'>
          <div className='container mx-auto px-4 md:px-6'>
            <div className='flex flex-col items-center space-y-12 text-center'>
              <div className='flex flex-col items-center space-y-4'>
                <div className='relative mb-4'>
                  <div className='absolute -inset-1 rounded-full bg-gradient-to-r from-indigo-500 to-purple-600 opacity-20 blur transition duration-1000' />
                  <Image
                    src='/logo.png'
                    alt='Yawmiya Logo'
                    width={128}
                    height={128}
                    className='relative rounded-3xl shadow-2xl'
                  />
                </div>
                <h1 className='text-4xl font-bold tracking-tighter sm:text-5xl md:text-6xl lg:text-7xl/none'>
                  Absolute Control <br className='hidden sm:block' />
                  <span className='bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent'>
                    Over Your Time, Everywhere
                  </span>
                </h1>
                <p className='mx-auto max-w-[800px] leading-relaxed text-zinc-500 md:text-xl dark:text-zinc-400'>
                  The first decentralized calendar built on the Nostr protocol.
                  Own your data, invite your friends, and manage your team
                  without the surveillance. Available on Desktop, Web, and
                  Mobile.
                </p>
                <div className='flex flex-col space-y-4 pt-6 sm:flex-row sm:space-y-0 sm:space-x-4'>
                  <Button
                    asChild
                    size='lg'
                    className='h-14 rounded-xl bg-indigo-600 px-8 text-lg font-bold text-white shadow-lg shadow-indigo-600/20 transition-all hover:scale-105 hover:bg-indigo-700'
                  >
                    <Link href='https://github.com/molk/projects/calendar'>
                      Download Yawmiya
                    </Link>
                  </Button>
                  <Button
                    variant='outline'
                    size='lg'
                    asChild
                    className='h-14 rounded-xl border-zinc-300 px-8 text-lg backdrop-blur-sm transition-all hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900'
                  >
                    <Link href='#showcase'>Explore Views</Link>
                  </Button>
                </div>
              </div>

              {/* Frosted Glass Demo Container with Mobile Merge */}
              <div className='relative mx-auto w-full max-w-5xl'>
                {/* Desktop View */}
                <div className='relative z-10 w-full rounded-2xl border border-white/20 bg-white/40 p-2 shadow-2xl backdrop-blur-md transition-transform duration-700 hover:rotate-[0.5deg] md:w-[90%] md:p-3 dark:border-zinc-800/50 dark:bg-black/40'>
                  <div className='overflow-hidden rounded-xl bg-white/50 shadow-inner dark:bg-zinc-900/50'>
                    <CalendarDemo />
                  </div>
                </div>

                {/* Mobile View - Floating/Overlapping */}
                <div className='absolute -right-2 -bottom-10 z-20 w-[220px] transition-transform duration-500 hover:-translate-y-2 sm:w-[260px] md:-right-8 md:bottom-2 lg:w-[300px]'>
                  <div className='relative aspect-[9/18] rounded-[2.5rem] border-[8px] border-zinc-900 bg-black shadow-[0_20px_50px_-12px_rgba(0,0,0,0.5)] ring-1 ring-white/20 dark:border-zinc-800 dark:ring-zinc-700'>
                    {/* Screen */}
                    <div className='absolute inset-0 overflow-hidden rounded-[2rem] bg-white dark:bg-zinc-950'>
                      {/* Notch */}
                      <div className='absolute top-0 left-1/2 z-40 h-6 w-24 -translate-x-1/2 rounded-b-xl bg-zinc-900' />

                      {/* Content */}
                      <div className='flex h-full flex-col pt-10'>
                        <div className='px-4 pb-2'>
                          <h3 className='text-lg font-bold tracking-tight'>
                            Upcoming
                          </h3>
                          <p className='text-xs text-zinc-500'>Today</p>
                        </div>
                        <div className='scale-90 opacity-90 transition-all hover:scale-100 hover:opacity-100'>
                          <DayDemo />
                        </div>

                        {/* Fake Mobile UI Elements */}
                        <div className='mt-auto space-y-2 px-3 pb-6 opacity-50 contrast-75 grayscale'>
                          <div className='h-16 rounded-xl bg-zinc-100 dark:bg-zinc-800' />
                          <div className='flex justify-around border-t border-zinc-100 pt-4 dark:border-zinc-800'>
                            <div className='h-1 w-12 rounded-full bg-zinc-300 dark:bg-zinc-700' />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Value Proposition - Snug Simple Aesthetic */}
        <section className='border-b border-zinc-100 bg-white py-24 dark:border-zinc-900 dark:bg-black'>
          <div className='container mx-auto px-4 md:px-6'>
            <div className='grid items-center gap-16 lg:grid-cols-2'>
              <div className='space-y-8'>
                <div className='space-y-4'>
                  <h2 className='text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl'>
                    Your Data. Your Keys. <br />
                    <span className='text-indigo-600'>Your Calendar.</span>
                  </h2>
                  <p className='text-lg leading-relaxed text-zinc-500 dark:text-zinc-400'>
                    Stop feeding big tech with your daily schedule. Yawmiya uses
                    Nostr to ensure that your events are stored in the relays
                    you trust, signed with the keys you own.
                  </p>
                </div>

                <div className='grid gap-6 sm:grid-cols-2'>
                  {[
                    {
                      icon: Lock,
                      title: 'End-to-End Privacy',
                      desc: 'Encrypted by default.',
                    },
                    {
                      icon: Users,
                      title: 'Collaborative',
                      desc: 'Invite via public keys.',
                    },
                    {
                      icon: Globe,
                      title: 'Decentralized',
                      desc: 'Sync across any relay.',
                    },
                    {
                      icon: Smartphone,
                      title: 'Native Everywhere',
                      desc: 'Desktop, Mobile & Web.',
                    },
                  ].map((item, i) => (
                    <div
                      key={i}
                      className='group rounded-2xl border border-zinc-100 bg-zinc-50 p-6 transition-all hover:border-indigo-100 hover:bg-indigo-50/50 hover:shadow-sm dark:border-zinc-800 dark:bg-zinc-900/50 dark:hover:bg-zinc-900'
                    >
                      <div className='mb-4 rounded-xl bg-white p-3 shadow-sm transition-colors group-hover:bg-indigo-500 group-hover:text-white dark:bg-zinc-800 dark:group-hover:bg-indigo-500'>
                        <item.icon className='h-6 w-6' />
                      </div>
                      <h4 className='font-bold'>{item.title}</h4>
                      <p className='text-sm text-zinc-500 dark:text-zinc-400'>
                        {item.desc}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Light Skeuomorphism Card */}
              <div className='relative'>
                <div className='absolute -inset-4 rounded-[40px] bg-gradient-to-tr from-indigo-100 to-purple-100 opacity-50 dark:from-indigo-900/20 dark:to-purple-900/20' />
                <div className='relative overflow-hidden rounded-3xl border border-white/50 bg-white/80 p-8 shadow-xl backdrop-blur-md dark:border-white/10 dark:bg-zinc-900/80'>
                  <DayDemo />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Views Showcase - Bento Grid Style */}
        <section id='showcase' className='bg-zinc-50 py-24 dark:bg-zinc-950'>
          <div className='container mx-auto px-4 md:px-6'>
            <div className='mb-16 space-y-4 text-center'>
              <h2 className='text-3xl font-bold tracking-tight sm:text-4xl'>
                Engineered for Versatility
              </h2>
              <p className='mx-auto max-w-2xl text-zinc-500 dark:text-zinc-400'>
                Whether you&apos;re planning your month or managing your
                hour-by-hour meetings, Yawmiya provides beautiful, idiomatic
                views.
              </p>
            </div>

            <div className='grid gap-8 lg:grid-cols-12'>
              {/* Main Feature - Weekly View */}
              <div className='lg:col-span-7'>
                <div className='h-full overflow-hidden rounded-3xl border border-zinc-200 bg-white p-8 shadow-sm transition-all hover:shadow-md dark:border-zinc-800 dark:bg-zinc-900'>
                  <div className='mb-6 flex items-center justify-between'>
                    <h3 className='text-xl font-bold'>Weekly Precision</h3>
                    <div className='flex gap-2'>
                      <div className='h-3 w-3 rounded-full bg-red-400' />
                      <div className='h-3 w-3 rounded-full bg-yellow-400' />
                      <div className='h-3 w-3 rounded-full bg-green-400' />
                    </div>
                  </div>
                  <div className='rounded-xl border border-zinc-100 bg-zinc-50/50 p-4 dark:border-zinc-800 dark:bg-black/20'>
                    <WeekDemo />
                  </div>
                </div>
              </div>

              {/* Secondary Feature - Invite System */}
              <div className='flex flex-col justify-center rounded-3xl bg-gradient-to-br from-indigo-600 to-purple-700 p-8 text-white shadow-xl lg:col-span-5'>
                <div className='mb-8 rounded-2xl bg-white/10 p-4 backdrop-blur-sm'>
                  <Users className='h-8 w-8 text-indigo-100' />
                </div>
                <h3 className='mb-4 text-3xl font-bold'>Invite the World</h3>
                <p className='mb-8 text-lg leading-relaxed text-indigo-100'>
                  Collaborate without central authority. Send invitations to
                  your friends or teammates. Manage RSVPs directly via the
                  protocol.
                </p>
                <div className='flex items-center gap-4'>
                  <div className='flex -space-x-3'>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div
                        key={i}
                        className='h-10 w-10 border-2 border-indigo-600 bg-white/20 backdrop-blur-sm first:rounded-l-full last:rounded-r-full hover:bg-white/30'
                      />
                    ))}
                  </div>
                  <div className='text-sm font-medium text-indigo-100'>
                    +12 others
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* CTA Section */}
        <section className='w-full border-t border-zinc-100 bg-white py-24 dark:border-zinc-900 dark:bg-black'>
          <div className='container mx-auto px-4 md:px-6'>
            <div className='flex flex-col items-center gap-8 rounded-[40px] bg-zinc-950 px-6 py-16 text-center text-white shadow-2xl md:px-12 dark:bg-zinc-900'>
              <h2 className='text-3xl font-bold tracking-tight sm:text-4xl md:text-5xl'>
                Ready to reclaim your schedule?
              </h2>
              <p className='max-w-[700px] text-lg text-zinc-400'>
                Join the decentralized revolution. Open source, transparent, and
                forever free.
              </p>
              <Button
                asChild
                size='lg'
                className='h-14 rounded-full bg-white px-8 text-lg font-bold text-black transition-all hover:scale-105 hover:bg-zinc-200'
              >
                <Link href='https://github.com/molk/projects/calendar'>
                  Get Started Now <ArrowRight className='ml-2 h-5 w-5' />
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className='flex w-full shrink-0 flex-col items-center gap-2 border-t bg-zinc-50 px-4 py-10 sm:flex-row md:px-6 dark:bg-zinc-950'>
        <div className='flex flex-col items-start gap-1'>
          <p className='text-xs font-bold tracking-widest uppercase'>
            Yawmiya Calendar
          </p>
          <p className='text-[10px] text-zinc-500 dark:text-zinc-400'>
            © 2025 The People. Built on Nostr.
          </p>
        </div>
        <nav className='mt-4 flex gap-4 sm:mt-0 sm:ml-auto sm:gap-6'>
          <Link
            className='text-sm font-medium underline-offset-4 hover:underline'
            href='https://github.com/molk/projects/calendar'
          >
            Source Code
          </Link>
          <Link
            className='text-sm font-medium underline-offset-4 hover:underline'
            href='/status'
          >
            Network Health
          </Link>
        </nav>
      </footer>
    </div>
  );
}
