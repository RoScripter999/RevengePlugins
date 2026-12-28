import { findByProps, findByStoreName } from "@vendetta/metro";
import { FluxDispatcher } from "@vendetta/metro/common";

type MessageCreateEvent = {
    channelId?: string;
    message?: {
        author?: { id?: string };
        content?: string;
        state?: unknown;
    };
};

const SelectedChannelStore = findByStoreName("SelectedChannelStore");
const UserStore = findByStoreName("UserStore");
const MessageUtil = findByProps("sendBotMessage");
const sayCommand = /^\.say\s+<@!?(\d+)>\s+"([^"]+)"\s*$/;

async function onMessage(event: MessageCreateEvent) {
    const message = event.message;
    const currentUserId = UserStore.getCurrentUser()?.id;

    if (
        !message?.content ||
        !currentUserId ||
        message.author?.id !== currentUserId ||
        message.state ||
        !event.channelId ||
        event.channelId !== SelectedChannelStore.getChannelId()
    ) {
        return;
    }

    const match = sayCommand.exec(message.content);
    if (!match) return;

    if (typeof MessageUtil?.sendMessage !== "function") {
        console.error("[NULL] Could not find the message send action.");
        return;
    }

    const [, userId, content] = match;
    if (currentUserId === userId) {
        try {
            await MessageUtil.sendMessage(event.channelId, { content }, undefined, {
                nonce: Date.now().toString(),
            });
        } catch (error) {
            console.error("[NULL] Failed to send .say message:", error);
        }
    }
}

export default {
    onLoad() {
        FluxDispatcher.subscribe("MESSAGE_CREATE", onMessage);
    },
    onUnload() {
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMessage);
    },
};
