import { Button } from '@/components/ui/button';
import Link from 'next/link';
import Image from 'next/image';
import CalendarDemo from '@/components/CalendarDemo';
import WeekDemo from '@/components/WeekDemo';
import DayDemo from '@/components/DayDemo';
import { ShieldCheck, Users, Globe, Zap } from 'lucide-react';

export default function Home() {
  return (
    <div className='flex min-h-screen flex-col font-sans'>
      <header className='bg-background/80 sticky top-0 z-50 flex h-14 items-center border-b px-4 backdrop-blur-md lg:px-6'>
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
        {/* Hero Section */}
        <section className='w-full border-b border-zinc-200 bg-zinc-50 py-12 md:py-24 lg:py-32 xl:py-48 dark:border-zinc-800 dark:bg-zinc-950'>
          <div className='container mx-auto px-4 md:px-6'>
            <div className='flex flex-col items-center space-y-12 text-center'>
              <div className='flex flex-col items-center space-y-4'>
                <Image
                  src='/logo.png'
                  alt='Yawmiya Logo'
                  width={128}
                  height={128}
                  className='mb-4 rounded-3xl shadow-xl'
                />
                <h1 className='text-3xl font-bold tracking-tighter sm:text-4xl md:text-5xl lg:text-7xl/none'>
                  Absolute Control Over Your Time
                </h1>
                <p className='mx-auto max-w-[800px] leading-relaxed text-zinc-500 md:text-xl dark:text-zinc-400'>
                  The first decentralized calendar built on the Nostr protocol.
                  Own your data, invite your friends, and manage your team
                  without the surveillance.
                </p>
                <div className='flex flex-col space-y-4 pt-6 sm:flex-row sm:space-y-0 sm:space-x-4'>
                  <Button
                    asChild
                    size='lg'
                    className='h-14 rounded-xl bg-indigo-600 px-8 text-lg font-bold text-white hover:bg-indigo-700'
                  >
                    <Link href='https://github.com/molk/projects/calendar'>
                      Download Yawmiya
                    </Link>
                  </Button>
                  <Button
                    variant='outline'
                    size='lg'
                    asChild
                    className='h-14 rounded-xl border-zinc-300 px-8 text-lg dark:border-zinc-700'
                  >
                    <Link href='#showcase'>Explore Views</Link>
                  </Button>
                </div>
              </div>

              <div className='mx-auto w-full max-w-5xl'>
                <CalendarDemo />
              </div>
            </div>
          </div>
        </section>

        {/* Value Proposition */}
        <section className='border-b border-zinc-100 bg-white py-20 dark:border-zinc-900 dark:bg-black'>
          <div className='container mx-auto px-4 md:px-6'>
            <div className='grid items-center gap-12 lg:grid-cols-2'>
              <div className='space-y-6'>
                <h2 className='text-3xl font-bold tracking-tight sm:text-4xl'>
                  Your Data, Your Keys, Your Calendar.
                </h2>
                <p className='text-lg text-zinc-500 dark:text-zinc-400'>
                  Stop feeding big tech with your daily schedule. Yawmiya uses
                  Nostr to ensure that your events are stored in the relays you
                  trust, signed with the keys you own.
                </p>
                <ul className='space-y-4'>
                  {[
                    {
                      icon: ShieldCheck,
                      title: 'End-to-End Privacy',
                      desc: 'Events are encrypted by default.',
                    },
                    {
                      icon: Users,
                      title: 'Collaborative by Design',
                      desc: 'Invite friends and teams using their public keys.',
                    },
                    {
                      icon: Globe,
                      title: 'Decentralized Sync',
                      desc: 'Access your calendar from any client on any relay.',
                    },
                    {
                      icon: Zap,
                      title: 'Tauri Native',
                      desc: 'Blazing fast desktop and mobile performance.',
                    },
                  ].map((item, i) => (
                    <li key={i} className='flex items-start gap-4'>
                      <div className='rounded-lg bg-indigo-50 p-2 dark:bg-indigo-900/30'>
                        <item.icon className='h-5 w-5 text-indigo-600' />
                      </div>
                      <div>
                        <h4 className='font-bold'>{item.title}</h4>
                        <p className='text-sm text-zinc-500 dark:text-zinc-400'>
                          {item.desc}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
              <div className='rounded-3xl border border-zinc-100 bg-zinc-50 p-8 dark:border-zinc-800 dark:bg-zinc-900/50'>
                <DayDemo />
              </div>
            </div>
          </div>
        </section>

        {/* Views Showcase */}
        <section id='showcase' className='bg-zinc-50 py-20 dark:bg-zinc-950'>
          <div className='container mx-auto px-4 md:px-6'>
            <div className='mb-16 space-y-4 text-center'>
              <h2 className='text-3xl font-bold tracking-tight sm:text-4xl'>
                Engineered for Versatility
              </h2>
              <p className='mx-auto max-w-2xl text-zinc-500 dark:text-zinc-400'>
                Whether you're planning your month or managing your hour-by-hour
                meetings, Yawmiya provides beautiful, idiomatic views.
              </p>
            </div>

            <div className='grid gap-8 lg:grid-cols-2'>
              <div className='space-y-4'>
                <h3 className='pl-2 text-xl font-bold'>Weekly Precision</h3>
                <WeekDemo />
              </div>
              <div className='flex flex-col justify-center space-y-6 rounded-3xl bg-gradient-to-br from-indigo-600 to-purple-700 p-8 text-white'>
                <h3 className='text-3xl font-bold'>Invite the World</h3>
                <p className='text-lg leading-relaxed text-indigo-100'>
                  Collaborate without central authority. Send invitations to
                  your friends or teammates. Manage RSVPs directly via the
                  protocol. It's social, it's open, and it's YOURS.
                </p>
                <div className='flex -space-x-3'>
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div
                      key={i}
                      className='h-10 w-10 rounded-full border-2 border-indigo-600 bg-white/20 backdrop-blur-sm'
                    />
                  ))}
                  <div className='flex h-10 w-10 items-center justify-center rounded-full border-2 border-indigo-600 bg-indigo-500 text-xs font-bold'>
                    +12
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id='features' className='w-full bg-white py-20 dark:bg-black'>
          <div className='container mx-auto px-4 md:px-6'>
            <div className='grid gap-8 md:grid-cols-3'>
              <div className='flex flex-col items-center space-y-4 rounded-2xl border border-zinc-100 p-6 text-center dark:border-zinc-900'>
                <div className='bg-primary/10 rounded-full p-4'>
                  <ShieldCheck className='text-primary h-6 w-6' />
                </div>
                <h3 className='text-xl font-bold'>Protocol Level</h3>
                <p className='text-sm text-zinc-500 dark:text-zinc-400'>
                  No servers, just relays. Your calendar lives on the most
                  resilient network ever built.
                </p>
              </div>
              <div className='flex flex-col items-center space-y-4 rounded-2xl border border-zinc-100 p-6 text-center dark:border-zinc-900'>
                <div className='bg-primary/10 rounded-full p-4'>
                  <Users className='text-primary h-6 w-6' />
                </div>
                <h3 className='text-xl font-bold'>Team Friendly</h3>
                <p className='text-sm text-zinc-500 dark:text-zinc-400'>
                  Shared calendars and public event discovered via NIP-52
                  support.
                </p>
              </div>
              <div className='flex flex-col items-center space-y-4 rounded-2xl border border-zinc-100 p-6 text-center dark:border-zinc-900'>
                <div className='bg-primary/10 rounded-full p-4'>
                  <Globe className='text-primary h-6 w-6' />
                </div>
                <h3 className='text-xl font-bold'>Global Access</h3>
                <p className='text-sm text-zinc-500 dark:text-zinc-400'>
                  Switch clients, switch devices. Your data follows you
                  everywhere effortlessly.
                </p>
              </div>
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
