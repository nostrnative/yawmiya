import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import Link from 'next/link';
import Image from 'next/image';
import { ModeToggle } from '@/components/mode-toggle';

const relays = [
  { name: 'wss://relay.damus.io', status: 'online', latency: '120ms' },
  { name: 'wss://nos.lol', status: 'online', latency: '85ms' },
  { name: 'wss://relay.snort.social', status: 'online', latency: '150ms' },
  { name: 'wss://purplerelay.com', status: 'offline', latency: '-' },
];

export default function StatusPage() {
  return (
    <div className='flex min-h-screen flex-col'>
      <header className='border-b font-sans'>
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

      <main className='flex-1 py-10 font-sans'>
        <div className='container mx-auto px-6 md:px-12 lg:px-20 xl:px-32'>
          <h1 className='mb-8 text-4xl font-bold tracking-tight'>
            System Status
          </h1>

          <div className='mb-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3'>
            <Card>
              <CardHeader>
                <CardTitle>Global Network</CardTitle>
                <CardDescription>
                  Overall status of the Nostr network
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className='text-2xl font-bold text-green-500'>
                  Operational
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>App Version</CardTitle>
                <CardDescription>Latest stable release</CardDescription>
              </CardHeader>
              <CardContent>
                <div className='text-2xl font-bold'>v0.1.0</div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Last Sync</CardTitle>
                <CardDescription>Local synchronization status</CardDescription>
              </CardHeader>
              <CardContent>
                <div className='text-2xl font-bold'>2 mins ago</div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Nostr Relays</CardTitle>
              <CardDescription>
                Connectivity status to common relays
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Relay Address</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className='text-right'>Latency</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {relays.map((relay) => (
                    <TableRow key={relay.name}>
                      <TableCell className='font-medium'>{relay.name}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            relay.status === 'online' ? 'default' : 'destructive'
                          }
                        >
                          {relay.status}
                        </Badge>
                      </TableCell>
                      <TableCell className='text-right'>
                        {relay.latency}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      </main>

      <footer className='border-t font-sans py-6'>
        <div className='container mx-auto flex flex-col items-center gap-2 px-6 sm:flex-row md:px-12 lg:px-20 xl:px-32'>
          <p className='text-xs text-zinc-500 dark:text-zinc-400'>
            © 2025 Yawmiya. All rights reserved.
          </p>
          <nav className='flex gap-4 sm:ml-auto sm:gap-6'>
            <Link
              className='text-xs underline-offset-4 hover:underline'
              href='https://github.com/molk/projects/calendar'
            >
              GitHub
            </Link>
            <Link
              className='text-xs underline-offset-4 hover:underline'
              href='/privacy'
            >
              Privacy
            </Link>
            <Link
              className='text-xs underline-offset-4 hover:underline'
              href='/status'
            >
              Status
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
