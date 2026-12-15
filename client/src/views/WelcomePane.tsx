import { MessageSquare, Search } from "lucide-react";
import { useController, useMode } from "../app/context";
import { Button, EmptyState } from "../components/ui";

export function WelcomePane() {
  const controller = useController();
  const name = useMode((s) => s.me?.displayName.split(" ")[0] ?? "");
  return (
    <EmptyState icon={<MessageSquare />} title={name ? `Welcome, ${name}` : "Welcome"}
      action={<Button onClick={() => controller.openCommandBar(true)}><Search size={16} aria-hidden /> Jump to… <kbd style={{ marginLeft: 4 }}>Ctrl K</kbd></Button>}>
      Pick a chat on the left, or start a new one with one person or a group.
    </EmptyState>
  );
}
