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
    className: 'md:col-span-2 lg:col-span-2 row-span-2',
    gradient: 'from-blue-500/20 via-indigo-500/10 to-transparent',
    iconBg: 'bg-blue-500',
  },
  {
    title: 'RSVPs & Invites',
    description:
      'Send invitations to any pubkey. Track RSVPs in real-time with Kind 31925 responses.',
    icon: Users,
    className: 'md:col-span-1 lg:col-span-1',
    gradient: 'from-purple-500/20 to-transparent',
    iconBg: 'bg-purple-500',
  },
  {
    title: 'Offline-First',
    description:
      'Total reliability. Sync to your local relay for instant, offline access.',
    icon: CloudOff,
    className: 'md:col-span-1 lg:col-span-1',
    gradient: 'from-emerald-500/20 to-transparent',
    iconBg: 'bg-emerald-500',
  },
  {
    title: 'Managed Spaces',
    description:
      'Organize your time with Work, Personal, and Travel calendars.',
    icon: Layers,
    className: 'md:col-span-1 lg:col-span-1',
    gradient: 'from-indigo-500/20 to-transparent',
    iconBg: 'bg-indigo-500',
  },
  {
    title: 'Encrypted DMs',
    description:
      'Send private event reminders via encrypted DMs directly from your calendar.',
    icon: Lock,
    className: 'md:col-span-1 lg:col-span-1',
    gradient: 'from-zinc-500/20 to-transparent',
    iconBg: 'bg-zinc-800',
  },
  {
    title: 'Cross-Platform Experience',
    description:
      'Desktop, Web, and Mobile support. Seamlessly sync your schedule across all your devices with a unified experience.',
    icon: Smartphone,
    className: 'md:col-span-2 lg:col-span-2',
    gradient: 'from-cyan-500/20 via-blue-500/10 to-transparent',
    iconBg: 'bg-cyan-500',
  },
  {
    title: 'Import & Follow',
    description:
      'Seamlessly subscribe to other users\' public calendars. Stay updated with your favorite creators.',
    icon: UserPlus,
    className: 'md:col-span-2 lg:col-span-2',
    gradient: 'from-orange-500/20 via-yellow-500/10 to-transparent',
    iconBg: 'bg-orange-500',
  },
];

export default function Features() {
  return (
    <section id='features' className='relative overflow-hidden bg-background py-24'>
      {/* Background decoration */}
      <div className='absolute inset-0 z-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)]' />
      
      <div className='container relative z-10 mx-auto px-6 md:px-12 lg:px-20 xl:px-32'>
        <div className='mb-20 flex flex-col items-center text-center'>
          <div className='mb-4 inline-flex items-center rounded-full bg-indigo-500/10 px-3 py-1 text-sm font-semibold text-indigo-600 dark:text-indigo-400'>
            Powerful Features
          </div>
          <h2 className='text-3xl font-bold tracking-tight sm:text-4xl md:text-5xl lg:text-6xl'>
            Everything you expect, <br />
            <span className='bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 bg-clip-text text-transparent'>
              built differently.
            </span>
          </h2>
        </div>

        <div className='grid grid-cols-1 gap-4 md:grid-cols-3 lg:grid-cols-4 lg:grid-rows-3'>
          {features.map((feature, i) => (
            <div
              key={i}
              className={cn(
                'group relative flex flex-col justify-between overflow-hidden rounded-[2rem] border border-border bg-card p-8 transition-all hover:border-indigo-500/30 hover:shadow-2xl hover:shadow-indigo-500/10',
                feature.className
              )}
            >
              <div
                className={cn(
                  'absolute inset-0 bg-gradient-to-br opacity-0 transition-opacity duration-500 group-hover:opacity-100',
                  feature.gradient
                )}
              />
              
              <div className='relative z-10'>
                <div className={cn(
                  'mb-6 inline-flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-lg transition-transform duration-500 group-hover:scale-110 group-hover:rotate-3',
                  feature.iconBg
                )}>
                  <feature.icon className='h-6 w-6' />
                </div>
                <h3 className='mb-3 text-2xl font-bold tracking-tight'>{feature.title}</h3>
                <p className='text-muted-foreground leading-relaxed'>
                  {feature.description}
                </p>
              </div>
              
              <div className='relative z-10 mt-8 flex items-center text-sm font-medium text-indigo-600 opacity-0 transition-all duration-300 group-hover:translate-x-1 group-hover:opacity-100 dark:text-indigo-400'>
                Learn more <Shield className='ml-2 h-4 w-4' />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
