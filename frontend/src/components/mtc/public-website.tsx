import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Brand } from './shell';
import port from '@/assets/mtc-port.asset.json';

export function PublicWebsite() {
  return <div>
    <header className="public-header"><Link to="/website" className="no-underline"><Brand /></Link><Button asChild variant="secondary"><Link to="/login">Sign in to workspace<ArrowRight /></Link></Button></header>
    <section className="public-hero"><img src={port.url} alt="Cargo containers and cranes at a Chinese international port" /><div className="public-hero-content"><h1>MTC Global</h1><p>Trade without borders. Connecting Tanzania and China through sourcing, supplier payments, warehousing and logistics.</p><Button asChild variant="secondary"><Link to="/login">Contact our team<ArrowRight /></Link></Button></div></section>
    <section className="public-section"><h2>Tanzania ↔ China</h2><p>From finding the right product to coordinating its journey.</p><p className="mt-4 max-w-2xl text-muted-foreground">MTC Global coordinates sourcing, supplier payments, warehouse discovery and international logistics through one connected business-operations platform.</p></section>
  </div>;
}
