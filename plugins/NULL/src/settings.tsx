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

export default function NullSettings() {
    const [secretKey, setSecretKey] = React.useState(
        typeof plugin.storage.secretKey === "string" ? plugin.storage.secretKey : "",
    );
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
                        label="Shared chat key"
                        placeholder="Enter the key used to encode messages"
                        secureTextEntry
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
