using Mode.Api.Auth;
using Mode.Api.Authorization;
using Mode.Api.Endpoints;
using Mode.Api.Notifications;
using Mode.Api.Realtime;
using Mode.Infrastructure.Data;

namespace Mode.Api.Messaging;

/// <summary>
/// "Ada added Bola" style lines in group chats. Stored as bot messages from <see cref="AuthorId"/> so they replay,
/// search and export like any message, but they notify nobody.
/// </summary>
public sealed class SystemEvents(
    ModeDbContext db, AccessPolicy policy, MessageStore store, MentionProcessor mentions, NotificationService notifications,
    RealtimeNotifier notifier, TimeProvider clock)
{
    public const string AuthorId = "system:chat";
    public const string BotName = "Mode";

    public Task PostAsync(Guid conversationId, string markdown, CancellationToken ct)
    {
        var system = new CurrentUser(AuthorId, BotName, null, false, false);
        var deps = new MessageEndpoints.MessageDependencies(system, db, policy, store, mentions, notifications, notifier, clock);
        var draft = new MessageEndpoints.NewMessage(
            Guid.NewGuid(), new RoomRef(RoomType.Conversation, conversationId), markdown, ParsedMentions.None, null, [], null, BotName);
        return MessageEndpoints.InsertAsync(draft, deps, ct);
    }

    public static string Name(string displayName) => "**" + MessageContent.EscapeText(displayName) + "**";
}
