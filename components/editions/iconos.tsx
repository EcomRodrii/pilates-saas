import {
  Ban, Bell, CalendarDays, CalendarPlus, CirclePause, Clock, CreditCard, Euro, Eye, Fingerprint, Flag, Gift, Globe, GraduationCap,
  Heart, Inbox, Layers, LayoutGrid, Link2, ListChecks, Mail, MapPin, Megaphone, MessageCircle, Palette, PenLine, Plug, QrCode,
  Repeat, Search, Share2, ShieldCheck, Smartphone, Sparkles, Star, Store, Sun, Tag, Trophy, UserX, Users, Video, Wallet, Wifi,
  RefreshCw, type LucideIcon,
} from 'lucide-react';
import type { NombreIcono } from '@/lib/editions/2027/cajas';

/** Los iconos de las cajas y de los puntos (lib/editions/2027/cajas.ts). Un nombre sin icono no compila. */
export const ICONOS: Record<NombreIcono, LucideIcon> = {
  movil: Smartphone, usuarios: Users, tarjeta: CreditCard, buscar: Search, corazon: Heart, trofeo: Trophy, 'calendario-mas': CalendarPlus,
  qr: QrCode, capas: Layers, euro: Euro, ubicacion: MapPin, megafono: Megaphone, paleta: Palette, firma: PenLine, escudo: ShieldCheck,
  video: Video, 'usuario-fuera': UserX, mundo: Globe, mensaje: MessageCircle, estrella: Star, regalo: Gift, reloj: Clock, lista: ListChecks,
  rejilla: LayoutGrid, pausa: CirclePause, calendario: CalendarDays, prohibido: Ban, repetir: RefreshCw, chispas: Sparkles, bandeja: Inbox,
  campana: Bell, enchufe: Plug, enlace: Link2, etiqueta: Tag, birrete: GraduationCap, wifi: Wifi, huella: Fingerprint, sol: Sun,
  cartera: Wallet, tienda: Store, ojo: Eye, compartir: Share2, bandera: Flag, 'repetir-semana': Repeat, correo: Mail,
};

export function Icono({ nombre, className }: { nombre: NombreIcono; className?: string }) {
  const I = ICONOS[nombre];
  return <I className={className} aria-hidden="true" strokeWidth={2.2} />;
}
