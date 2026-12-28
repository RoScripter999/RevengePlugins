import { plugin } from "@vendetta";
import { findByProps, findByStoreName } from "@vendetta/metro";
import { FluxDispatcher } from "@vendetta/metro/common";
import { showToast } from "@vendetta/ui/toasts";

import { decodeStringToMessage, isEncodedMessage } from "./stringCodec";
import Settings from "./settings";

type PluginMessage = {
    id?: string;
    channel_id?: string;
    author?: { id?: string };
    content?: string;
    state?: unknown;
    wasDecoded?: boolean;
};

type MessageCreateEvent = {
    channelId?: string;
    message?: PluginMessage;
};

type MessageUpdateEvent = {
    message?: PluginMessage;
};

type LoadMessagesEvent = {
    newMessages?: PluginMessage[];
};

type CacheLoadedEvent = {
    messages?: Record<string, PluginMessage[]>;
};

const SelectedChannelStore = findByStoreName("SelectedChannelStore");
const MessageStore = findByStoreName("MessageStore");
const UserStore = findByStoreName("UserStore");
const MessageUtil = findByProps("sendBotMessage");
const handledCommands = new Set<string>();
const sayCommand = /^\.say\s+<@!?(\d+)>\s+"([^"]+)"\s*$/;
const safeChatCommand = /^\.safeChat\s+(true|false)\s*$/i;
let hasShownDecodeResult = false;
let hasShownMissingKey = false;

function getSecretKeys(): string[] {
    const stored = plugin.storage.secretKey as unknown;
    const values: string[] = [];
    const add = (value: unknown) => {
        if (typeof value !== "string") return;
        const key = value.trim();
        if (key) values.push(key);
    };

    if (typeof stored === "string") {
        stored.split(/\r?\n/).forEach(add);
    } else if (Array.isArray(stored)) {
        for (const entry of stored) {
            if (typeof entry === "string") {
                add(entry);
            } else if (entry && typeof entry === "object") {
                const key = entry as { name?: unknown; value?: unknown; selected?: unknown };
                if (key.name === "Main" || key.selected === true) add(key.value);
            }
        }
    }

    return [...new Set(values)];
}

function markCommandHandled(message: PluginMessage) {
    const id = message.id;
    if (!id) return false;
    if (handledCommands.has(id)) return true;

    handledCommands.add(id);
    if (handledCommands.size > 500) {
        const oldest = handledCommands.values().next().value;
        if (oldest) handledCommands.delete(oldest);
    }

    return false;
}

async function onMessage(event: MessageCreateEvent) {
    const message = event.message;
    const currentUserId = UserStore.getCurrentUser()?.id;

    if (!message?.content || !currentUserId || message.author?.id !== currentUserId || message.state) {
        if (
            message?.content &&
            message.channel_id &&
            message.id &&
            plugin.storage.decodeMessages !== false &&
            isEncodedMessage(message.content)
        ) {
            await decodeCandidate(message);
        }
        return;
    }

    const safeChatMatch = safeChatCommand.exec(message.content);
    if (safeChatMatch) {
        if (markCommandHandled(message)) return;
        plugin.storage.decodeMessages = safeChatMatch[1].toLowerCase() === "true";
        showToast(`NULL decoding ${plugin.storage.decodeMessages ? "enabled" : "disabled"}`);
        return;
    }

    const currentChannelId = event.channelId;
    if (
        currentChannelId &&
        currentChannelId === SelectedChannelStore.getChannelId() &&
        !message.state
    ) {
        const match = sayCommand.exec(message.content);
        if (match) {
            if (markCommandHandled(message)) return;

            if (typeof MessageUtil?.sendMessage !== "function") {
                console.error("[NULL] Could not find the message send action.");
                return;
            }

            const [, userId, content] = match;
            if (currentUserId === userId) {
                try {
                    await MessageUtil.sendMessage(currentChannelId, { content }, undefined, {
                        nonce: Date.now().toString(),
                    });
                } catch (error) {
                    console.error("[NULL] Failed to send .say message:", error);
                }
            }
            return;
        }
    }

    if (
        plugin.storage.decodeMessages !== false &&
        message.channel_id &&
        message.id &&
        isEncodedMessage(message.content)
    ) {
        await decodeCandidate(message);
    }
}

async function decodeCandidate(message?: PluginMessage) {
    if (
        plugin.storage.decodeMessages !== false &&
        message?.content &&
        message.channel_id &&
        message.id &&
        isEncodedMessage(message.content)
    ) {
        if (getSecretKeys().length === 0) {
            if (!hasShownMissingKey) {
                showToast("NULL: set the shared chat key in plugin settings");
                hasShownMissingKey = true;
            }
            return;
        }

        await decodeMessage(message);
    }
}

function onMessageUpdate(event: MessageUpdateEvent) {
    void decodeCandidate(event.message);
}

function onMessagesLoaded(event: LoadMessagesEvent) {
    for (const message of event.newMessages ?? []) {
        void decodeCandidate(message);
    }
}

function onCacheLoaded(event: CacheLoadedEvent) {
    for (const messages of Object.values(event.messages ?? {})) {
        for (const message of messages) {
            void decodeCandidate(message);
        }
    }
}

async function decodeMessage(message: PluginMessage) {
    const secretKeys = getSecretKeys();
    if (secretKeys.length === 0) return;

    const original = message.content;
    if (!original || !message.channel_id || !message.id) return;

    try {
        const decoded = await decodeStringToMessage(original, message.channel_id, secretKeys);
        if (message.content !== original) return;

        const stored = MessageStore?.getMessage(message.channel_id, message.id);
        if (stored) {
            stored.content = decoded;
            stored.wasDecoded = true;
        }

        message.content = decoded;
        message.wasDecoded = true;
        FluxDispatcher.dispatch({ type: "MESSAGE_UPDATE", message });
        if (!hasShownDecodeResult) {
            showToast("NULL: message decoded");
            hasShownDecodeResult = true;
        }
    } catch (error) {
        console.error("[NULL] Failed to decode message:", error);
        if (!hasShownDecodeResult) {
            showToast("NULL: key or channel does not match");
            hasShownDecodeResult = true;
        }
    }
}

export default {
    onLoad() {
        showToast(
            plugin.storage.decodeMessages === false
                ? "NULL plugin loaded; decoding is disabled"
                : "NULL plugin loaded; decoding is enabled",
        );
        FluxDispatcher.subscribe("MESSAGE_CREATE", onMessage);
        FluxDispatcher.subscribe("MESSAGE_UPDATE", onMessageUpdate);
        FluxDispatcher.subscribe("LOAD_MESSAGES_SUCCESS", onMessagesLoaded);
        FluxDispatcher.subscribe("CACHE_LOADED", onCacheLoaded);
    },
    onUnload() {
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMessage);
        FluxDispatcher.unsubscribe("MESSAGE_UPDATE", onMessageUpdate);
        FluxDispatcher.unsubscribe("LOAD_MESSAGES_SUCCESS", onMessagesLoaded);
        FluxDispatcher.unsubscribe("CACHE_LOADED", onCacheLoaded);
    },
    settings: Settings,
};
