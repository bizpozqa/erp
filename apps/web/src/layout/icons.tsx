/** Maps icon names used in module manifests to lucide-react components. */
import {
  Activity, AppWindow, BarChart3, Boxes, Building2, Calculator, Circle, Contact, Database, CreditCard, LayoutDashboard, LayoutGrid, LifeBuoy,
  Package, Server, Settings, Shirt, ShoppingCart, Stamp, Store, TrendingUp, Truck, UserCog, Users, UtensilsCrossed, Wallet, type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  Activity, AppWindow, BarChart3, Boxes, Building2, Calculator, Contact, CreditCard, Database, LayoutDashboard, LayoutGrid, LifeBuoy, Package,
  Server, Settings, Shirt, ShoppingCart, Stamp, Store, TrendingUp, Truck, UserCog, Users, UtensilsCrossed, Wallet,
};

export function Icon({ name, className = 'h-4 w-4' }: { name?: string; className?: string }) {
  const C = (name && ICONS[name]) || Circle;
  return <C className={className} aria-hidden />;
}
