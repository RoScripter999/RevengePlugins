import { plugin } from "@vendetta";
import { findByProps, findByStoreName } from "@vendetta/metro";
import { FluxDispatcher } from "@vendetta/metro/common";
import { showInputAlert } from "@vendetta/ui/alerts";

import { decodeStringToMessage, isEncodedMessage } from "./stringCodec";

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

const SelectedChannelStore = findByStoreName("SelectedChannelStore");
const MessageStore = findByStoreName("MessageStore");
const UserStore = findByStoreName("UserStore");
const MessageUtil = findByProps("sendBotMessage");
const handledCommands = new Set<string>();
const sayCommand = /^\.say\s+<@!?(\d+)>\s+"([^"]+)"\s*$/;
const safeChatCommand = /^\.safeChat\s+(true|false)\s*$/i;

function requestSecretKey() {
    showInputAlert({
        title: "NULL decoder key",
        placeholder: "Enter the shared chat key",
        confirmText: "Save",
        initialValue: typeof plugin.storage.secretKey === "string" ? plugin.storage.secretKey : "",
        onConfirm(value) {
            const key = value.trim();
            if (!key) {
                console.error("[NULL] The decoder key cannot be empty.");
                return;
            }

            plugin.storage.secretKey = key;
            console.info("[NULL] Decoder key saved.");
        },
    });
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
            await decodeMessage(message);
        }
        return;
    }

    const safeChatMatch = safeChatCommand.exec(message.content);
    if (safeChatMatch) {
        if (markCommandHandled(message)) return;
        plugin.storage.decodeMessages = safeChatMatch[1].toLowerCase() === "true";
        return;
    }

    if (message.content.trim() === ".nullkey") {
        if (!markCommandHandled(message)) requestSecretKey();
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
        await decodeMessage(message);
    }
}

async function decodeMessage(message: PluginMessage) {
    const secretKey = plugin.storage.secretKey;
    if (typeof secretKey !== "string" || !secretKey.trim()) return;

    const original = message.content;
    if (!original || !message.channel_id || !message.id) return;

    try {
        const decoded = await decodeStringToMessage(original, message.channel_id, secretKey);
        if (message.content !== original) return;

        const stored = MessageStore?.getMessage(message.channel_id, message.id);
        if (stored) {
            stored.content = decoded;
            stored.wasDecoded = true;
        }

        message.content = decoded;
        message.wasDecoded = true;
        FluxDispatcher.dispatch({ type: "MESSAGE_UPDATE", message });
    } catch (error) {
        console.error("[NULL] Failed to decode message:", error);
    }
}

export default {
    onLoad() {
        if (typeof plugin.storage.secretKey !== "string" || !plugin.storage.secretKey.trim()) {
            requestSecretKey();
        }
        FluxDispatcher.subscribe("MESSAGE_CREATE", onMessage);
    },
    onUnload() {
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMessage);
    },
};
