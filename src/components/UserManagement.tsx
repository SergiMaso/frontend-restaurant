import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { listUsers, sendInvitation, deactivateUser, reactivateUser, deleteUser } from "@/services/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { UserPlus, UserX, UserCheck, Trash2, Copy, CheckCircle2, Mail, Clock, Shield } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTenantKey } from "@/hooks/useTenantKey";

interface User {
  id: number;
  email: string;
  full_name: string;
  role: 'superadmin' | 'owner' | 'admin' | 'staff';
  is_active: boolean;
  created_at: string;
  last_login: string | null;
}

const UserManagement = () => {
  const { t } = useTranslation("dashboard");
  const { t: tCommon } = useTranslation("common");
  const { dateLocale } = useLanguage();
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<'owner' | 'admin' | 'staff'>('admin');
  const [registerLink, setRegisterLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const { toast } = useToast();
  const { isSuperadmin } = useAuth();
  const queryClient = useQueryClient();
  const usersKey = useTenantKey(['users']);

  // Query per obtenir usuaris
  const { data: users = [], isLoading } = useQuery({
    queryKey: usersKey,
    queryFn: listUsers,
  });

  // Mutation per enviar invitació
  const inviteMutation = useMutation({
    mutationFn: sendInvitation,
    onSuccess: (data) => {
      toast({
        title: t("users.invitationSent"),
        description: data.email_sent
          ? t("users.invitationSentTo", { email })
          : t("users.invitationCreatedManual"),
      });

      // Si hi ha link manual, mostrar-lo
      if (data.register_link) {
        setRegisterLink(data.register_link);
      } else {
        setInviteDialogOpen(false);
        setEmail("");
        setRole('admin');
      }

      queryClient.invalidateQueries({ queryKey: usersKey });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: tCommon("error"),
        description: error.message || t("users.invitationError"),
      });
    },
  });

  // Mutation per desactivar usuari
  const deactivateMutation = useMutation({
    mutationFn: deactivateUser,
    onSuccess: () => {
      toast({
        title: t("users.userDeactivated"),
        description: t("users.userDeactivatedDesc"),
      });
      queryClient.invalidateQueries({ queryKey: usersKey });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: tCommon("error"),
        description: error.message || t("users.deactivateError"),
      });
    },
  });

  // Mutation per reactivar usuari
  const reactivateMutation = useMutation({
    mutationFn: reactivateUser,
    onSuccess: () => {
      toast({
        title: t("users.userReactivated"),
        description: t("users.userReactivatedDesc"),
      });
      queryClient.invalidateQueries({ queryKey: usersKey });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: tCommon("error"),
        description: error.message || t("users.reactivateError"),
      });
    },
  });

  // Mutation per eliminar usuari
  const deleteMutation = useMutation({
    mutationFn: deleteUser,
    onSuccess: () => {
      toast({
        title: t("users.userDeleted"),
        description: t("users.userDeletedDesc"),
      });
      queryClient.invalidateQueries({ queryKey: usersKey });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: tCommon("error"),
        description: error.message || t("users.deleteError"),
      });
    },
  });

  const handleInvite = () => {
    if (!email) {
      toast({
        variant: "destructive",
        title: tCommon("error"),
        description: t("users.emailRequired"),
      });
      return;
    }

    inviteMutation.mutate({ email, role });
  };

  const handleDeactivate = (userId: number) => {
    deactivateMutation.mutate(userId);
  };

  const handleReactivate = (userId: number) => {
    reactivateMutation.mutate(userId);
  };

  const handleDelete = (userId: number) => {
    deleteMutation.mutate(userId);
  };

  const copyToClipboard = () => {
    if (registerLink) {
      navigator.clipboard.writeText(registerLink);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);

      toast({
        title: t("users.linkCopied"),
        description: t("users.linkCopiedDesc"),
      });
    }
  };

  const getInitials = (name: string, fallbackEmail: string) => {
    const source = (name || fallbackEmail || "U").trim();
    const parts = source.split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  };

  const getRoleBadge = (userRole: string) => {
    const styles: Record<string, string> = {
      superadmin: "bg-primary/15 text-primary border-primary/30",
      owner: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
      admin: "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30",
      staff: "bg-muted text-muted-foreground border-border",
    };

    const labels: Record<string, string> = {
      superadmin: tCommon("roles.superadmin", { defaultValue: "Superadmin" }),
      owner: tCommon("roles.owner", { defaultValue: "Propietari" }),
      admin: tCommon("roles.admin", { defaultValue: "Administrador" }),
      staff: tCommon("roles.staff", { defaultValue: "Personal" }),
    };

    return (
      <Badge variant="outline" className={`font-medium whitespace-nowrap ${styles[userRole] || styles.staff}`}>
        {labels[userRole] || userRole}
      </Badge>
    );
  };

  const canManageUser = (u: User) =>
    u.role !== 'superadmin' && (isSuperadmin || u.role !== 'owner');

  if (isLoading) {
    return (
      <Card className="border-border/60 shadow-card rounded-2xl">
        <CardContent className="p-4 sm:p-6 space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 p-3 rounded-xl border border-border/50">
              <Skeleton className="h-10 w-10 rounded-full shrink-0" />
              <div className="space-y-2 flex-1">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-48" />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="border-border/60 shadow-card rounded-2xl overflow-hidden">
        <CardHeader className="p-4 sm:p-6 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="font-display text-lg sm:text-xl">{t("users.title")}</CardTitle>
              <CardDescription className="mt-1">{t("users.subtitle")}</CardDescription>
            </div>

            <Dialog open={inviteDialogOpen} onOpenChange={setInviteDialogOpen}>
              <DialogTrigger asChild>
                <Button className="w-full sm:w-auto h-10 rounded-xl shadow-sm shrink-0">
                  <UserPlus className="h-4 w-4 mr-2" />
                  {t("users.invite")}
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{t("users.inviteTitle")}</DialogTitle>
                  <DialogDescription>
                    {t("users.inviteDescription")}
                  </DialogDescription>
                </DialogHeader>
                
                {registerLink ? (
                  // Mostrar link de registre
                  <div className="space-y-4">
                    <div className="p-4 bg-muted rounded-md">
                      <p className="text-sm font-medium mb-2">{t("users.registerLink")}:</p>
                      <p className="text-xs break-all">{registerLink}</p>
                    </div>

                    <Button
                      onClick={copyToClipboard}
                      className="w-full"
                      variant={copiedLink ? "outline" : "default"}
                    >
                      {copiedLink ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 mr-2" />
                          {t("users.copied")}
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4 mr-2" />
                          {t("users.copyLink")}
                        </>
                      )}
                    </Button>

                    <Button
                      onClick={() => {
                        setInviteDialogOpen(false);
                        setRegisterLink(null);
                        setEmail("");
                        setRole('admin');
                      }}
                      variant="outline"
                      className="w-full"
                    >
                      {tCommon("close")}
                    </Button>
                  </div>
                ) : (
                  // Formulari d'invitació
                  <>
                    <div className="space-y-4 py-4">
                      <div className="space-y-2">
                        <Label htmlFor="email">{t("users.email")}</Label>
                        <Input
                          id="email"
                          type="email"
                          placeholder="user@example.com"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="role">{t("users.role")}</Label>
                        <Select value={role} onValueChange={(value: 'owner' | 'admin' | 'staff') => setRole(value)}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {isSuperadmin && (
                              <SelectItem value="owner">{t("users.roleOwnerDesc")}</SelectItem>
                            )}
                            <SelectItem value="admin">{t("users.roleAdminDesc")}</SelectItem>
                            <SelectItem value="staff">{t("users.roleStaffDesc")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <DialogFooter>
                      <Button variant="outline" onClick={() => setInviteDialogOpen(false)}>
                        {tCommon("cancel")}
                      </Button>
                      <Button onClick={handleInvite} disabled={inviteMutation.isPending}>
                        {inviteMutation.isPending ? t("users.sending") : t("users.sendInvitation")}
                      </Button>
                    </DialogFooter>
                  </>
                )}
              </DialogContent>
            </Dialog>
          </div>
        </CardHeader>
        
        <CardContent className="p-3 sm:p-6 pt-0">
          {/* MOBILE CARD LIST (< md) */}
          <div className="md:hidden space-y-3">
            {users.map((user: User) => {
              const manageable = canManageUser(user);
              return (
                <div
                  key={user.id}
                  className="rounded-2xl border border-border/70 bg-card p-3.5 shadow-sm space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <Avatar className="h-10 w-10 shrink-0">
                      <AvatarFallback className="bg-primary/15 text-primary text-xs font-semibold">
                        {getInitials(user.full_name, user.email)}
                      </AvatarFallback>
                    </Avatar>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-sm truncate">{user.full_name}</p>
                        <Badge
                          variant="outline"
                          className={`shrink-0 text-[11px] ${
                            user.is_active
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                              : "bg-destructive/15 text-destructive border-destructive/30"
                          }`}
                        >
                          {user.is_active ? t("users.active") : t("users.inactive")}
                        </Badge>
                      </div>

                      <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5 truncate">
                        <Mail className="h-3 w-3 shrink-0" />
                        <span className="truncate">{user.email}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/50 text-xs">
                    <div className="flex items-center gap-1.5">
                      <Shield className="h-3.5 w-3.5 text-muted-foreground" />
                      {getRoleBadge(user.role)}
                    </div>
                    <span className="text-muted-foreground inline-flex items-center gap-1 tabular-nums">
                      <Clock className="h-3 w-3 shrink-0" />
                      {user.last_login
                        ? format(new Date(user.last_login), "d MMM yyyy, HH:mm", { locale: dateLocale })
                        : t("users.never")}
                    </span>
                  </div>

                  {manageable && (
                    <div className="flex items-center gap-2 pt-1">
                      {user.is_active ? (
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button variant="outline" size="sm" className="flex-1 h-10 rounded-xl">
                              <UserX className="h-4 w-4 mr-1.5" />
                              {t("users.deactivate")}
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>{t("users.deactivateTitle")}</AlertDialogTitle>
                              <AlertDialogDescription>
                                {t("users.deactivateConfirm", { name: user.full_name })}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => handleDeactivate(user.id)}
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              >
                                {t("users.deactivate")}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1 h-10 rounded-xl"
                          onClick={() => handleReactivate(user.id)}
                        >
                          <UserCheck className="h-4 w-4 mr-1.5" />
                          {t("users.reactivate")}
                        </Button>
                      )}

                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-10 w-10 rounded-xl text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive shrink-0"
                            aria-label={tCommon("delete")}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>{t("users.deleteTitle")}</AlertDialogTitle>
                            <AlertDialogDescription>
                              {t("users.deleteConfirm", { name: user.full_name })}
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => handleDelete(user.id)}
                              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            >
                              {tCommon("delete")}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* DESKTOP TABLE (>= md) */}
          <div className="hidden md:block rounded-xl border border-border/60 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead>{t("users.name")}</TableHead>
                  <TableHead>{t("users.role")}</TableHead>
                  <TableHead>{t("users.status")}</TableHead>
                  <TableHead>{t("users.lastLogin")}</TableHead>
                  <TableHead className="text-right">{t("users.actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user: User) => (
                  <TableRow key={user.id} className="hover:bg-muted/30">
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar className="h-9 w-9 shrink-0">
                          <AvatarFallback className="bg-primary/15 text-primary text-xs font-semibold">
                            {getInitials(user.full_name, user.email)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="font-medium leading-tight truncate">{user.full_name}</p>
                          <p className="text-xs text-muted-foreground truncate">{user.email}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>{getRoleBadge(user.role)}</TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={
                          user.is_active
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                            : "bg-destructive/15 text-destructive border-destructive/30"
                        }
                      >
                        {user.is_active ? t("users.active") : t("users.inactive")}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground tabular-nums">
                      {user.last_login
                        ? format(new Date(user.last_login), "d MMM yyyy, HH:mm", { locale: dateLocale })
                        : t("users.never")}
                    </TableCell>
                    <TableCell className="text-right space-x-1">
                      {/* Deactivate button - for active users */}
                      {canManageUser(user) && user.is_active && (
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button variant="ghost" size="sm" className="rounded-lg">
                              <UserX className="h-4 w-4 mr-1" />
                              {t("users.deactivate")}
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>{t("users.deactivateTitle")}</AlertDialogTitle>
                              <AlertDialogDescription>
                                {t("users.deactivateConfirm", { name: user.full_name })}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => handleDeactivate(user.id)}
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              >
                                {t("users.deactivate")}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      )}

                      {/* Reactivate button - for inactive users */}
                      {canManageUser(user) && !user.is_active && (
                        <Button variant="ghost" size="sm" className="rounded-lg" onClick={() => handleReactivate(user.id)}>
                          <UserCheck className="h-4 w-4 mr-1" />
                          {t("users.reactivate")}
                        </Button>
                      )}

                      {/* Delete button - superadmin can delete anyone, owner can delete admin/staff */}
                      {canManageUser(user) && (
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button variant="ghost" size="sm" className="rounded-lg text-destructive hover:text-destructive">
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>{t("users.deleteTitle")}</AlertDialogTitle>
                              <AlertDialogDescription>
                                {t("users.deleteConfirm", { name: user.full_name })}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => handleDelete(user.id)}
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              >
                                {tCommon("delete")}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          
          {users.length === 0 && (
            <div className="text-center py-12 text-muted-foreground">
              {t("users.noUsers")}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default UserManagement;
