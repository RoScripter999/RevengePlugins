import { plugin } from "@vendetta";
import { findByProps } from "@vendetta/metro";
import { React } from "@vendetta/metro/common";

const { ScrollView } = findByProps("ScrollView");
const { TableRowGroup, TableSwitchRow, Stack } = findByProps(
    "TableSwitchRow",
    "TableRowGroup",
    "Stack",
);
const { TextInput } = findByProps("TextInput");

function getStoredKeys() {
    const stored: unknown = plugin.storage.secretKey;
    if (typeof stored === "string") return stored;
    if (!Array.isArray(stored)) return "";

    return stored
        .flatMap(entry => {
            if (!entry || typeof entry !== "object") return [];
            const key = entry as { name?: unknown; value?: unknown; selected?: unknown };
            return (key.name === "Main" || key.selected === true) && typeof key.value === "string"
                ? [key.value]
                : [];
        })
        .join("\n");
}

export default function NullSettings() {
    const [secretKey, setSecretKey] = React.useState(getStoredKeys);
    const [, forceUpdate] = React.useReducer((value: number) => value + 1, 0);

    return (
        <ScrollView style={{ flex: 1 }}>
            <Stack style={{ padding: 16 }} spacing={16}>
                <TableRowGroup title="Decoding">
                    <TableSwitchRow
                        label="Decode incoming messages"
                        value={plugin.storage.decodeMessages !== false}
                        onValueChange={(value: boolean) => {
                            plugin.storage.decodeMessages = value;
                            forceUpdate();
                        }}
                    />
                    <TextInput
                        label="Shared chat keys (one per line)"
                        placeholder="Enter the key used to encode messages"
                        multiline
                        numberOfLines={4}
                        value={secretKey}
                        onChange={(value: string) => {
                            setSecretKey(value);
                            plugin.storage.secretKey = value;
                        }}
                    />
                </TableRowGroup>
            </Stack>
        </ScrollView>
    );
}
