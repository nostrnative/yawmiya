'use client';

import {
  Users,
  Lock,
  Palette,
  Smartphone,
  Shield,
  Layers,
  CloudOff,
  UserPlus,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const features = [
  {
    title: 'Nostr Native',
    description:
      'Built on the open Nostr protocol (NIP-52). Your data lives on relays you choose, signed by keys only you own.',
    icon: Shield,
    className: 'md:col-span-2 lg:col-span-2',
    gradient: 'from-blue-500/10 to-indigo-500/10',
  },
  {
    title: 'RSVPs & Invites',
    description:
      'Send invitations to any pubkey. Track RSVPs in real-time with Kind 31925 responses.',
    icon: Users,
    className: 'md:col-span-1 lg:col-span-1',
    gradient: 'from-purple-500/10 to-pink-500/10',
  },
  {
    title: 'Offline-First Sync',
    description:
      'Total reliability. Sync to your local relay for instant, offline access. Yawmiya works even when the internet doesn&apos;t.',
    icon: CloudOff,
    className: 'md:col-span-1 lg:col-span-1',
    gradient: 'from-emerald-500/10 to-teal-500/10',
  },
  {
    title: 'Import & Follow',
    description:
      'Seamlessly subscribe to other users&apos; public calendars. Stay updated with your favorite creators and teammates.',
    icon: UserPlus,
    className: 'md:col-span-2 lg:col-span-1',
    gradient: 'from-orange-500/10 to-yellow-500/10',
  },
  {
    title: 'Managed Spaces',
    description:
      'Organize your time with Work, Personal, and Travel calendars using NIP-52 Kind 31924 lists.',
    icon: Layers,
    className: 'md:col-span-1 lg:col-span-1',
    gradient: 'from-indigo-500/10 to-cyan-500/10',
  },
  {
    title: 'Encrypted Reminders',
    description:
      'Send private event reminders via encrypted DMs (Kind 4/1059) directly from your calendar.',
    icon: Lock,
    className: 'md:col-span-1 lg:col-span-1',
    gradient: 'from-zinc-500/10 to-slate-500/10',
  },
  {
    title: 'Vivid Customization',
    description:
      'Assign custom colors to events and calendars. Support for repeating events up to 5 years.',
    icon: Palette,
    className: 'md:col-span-1 lg:col-span-1',
    gradient: 'from-red-500/10 to-orange-500/10',
  },
  {
    title: 'Cross-Platform',
    description:
      'Desktop, Web, and Mobile support. Seamlessly sync your schedule across all your devices.',
    icon: Smartphone,
    className: 'md:col-span-2 lg:col-span-2',
    gradient: 'from-cyan-500/10 to-blue-500/10',
  },
];

export default function Features() {
  return (
    <section id='features' className='px-4 py-24 md:px-6'>
      <div className='container mx-auto'>
        <div className='mb-16 flex flex-col items-center text-center'>
          <h2 className='text-3xl font-bold tracking-tight sm:text-4xl md:text-5xl'>
            Everything you expect, <br />
            <span className='bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent'>
              built differently.
            </span>
          </h2>
          <p className='mt-4 max-w-[700px] text-zinc-500 dark:text-zinc-400'>
            Yawmiya isn&apos;t just another calendar. It&apos;s a sovereign tool
            for time management that respects your privacy and the open web.
          </p>
        </div>

        <div className='grid grid-cols-1 gap-4 md:grid-cols-3 lg:grid-cols-4'>
          {features.map((feature, i) => (
            <div
              key={i}
              className={cn(
                'group relative overflow-hidden rounded-3xl border border-zinc-200 bg-white p-8 transition-all hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-700',
                feature.className
              )}
            >
              <div
                className={cn(
                  'absolute inset-0 bg-gradient-to-br opacity-0 transition-opacity group-hover:opacity-100',
                  feature.gradient
                )}
              />
              <div className='relative z-10'>
                <div className='mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-900 transition-all group-hover:scale-110 group-hover:bg-zinc-900 group-hover:text-white dark:bg-zinc-800 dark:text-zinc-100 dark:group-hover:bg-zinc-100 dark:group-hover:text-zinc-900'>
                  <feature.icon className='h-6 w-6' />
                </div>
                <h3 className='mb-2 text-xl font-bold'>{feature.title}</h3>
                <p className='text-sm leading-relaxed text-zinc-500 dark:text-zinc-400'>
                  {feature.description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
