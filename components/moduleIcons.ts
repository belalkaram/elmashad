import {
  Activity, AlertTriangle, BarChart, Bell, Boxes, ChefHat, CircleDot, Coffee, Gamepad2, Gift, History, LayoutDashboard, LayoutGrid,
  Package, Printer, QrCode, Receipt, Settings, ShieldCheck, ShoppingBag, ShoppingCart, Star, Tag, Truck, UserCog, Users,
  UtensilsCrossed, Wallet, Warehouse, type LucideIcon,
} from 'lucide-react';

// Keep in step with ICON_NAMES in core/modules.mjs.
const ICONS: Record<string, LucideIcon> = {
  Activity, AlertTriangle, BarChart, Bell, Boxes, ChefHat, CircleDot, Coffee, Gamepad2, Gift, History, LayoutDashboard, LayoutGrid,
  Package, Printer, QrCode, Receipt, Settings, ShieldCheck, ShoppingBag, ShoppingCart, Star, Tag, Truck, UserCog, Users,
  UtensilsCrossed, Wallet, Warehouse,
};

export const moduleIcon = (name: string): LucideIcon => ICONS[name] ?? Package;
