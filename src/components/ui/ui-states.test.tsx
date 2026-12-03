import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DataTable, type DataTableColumn } from "./data-table";

interface Row {
  id: string;
  name: string;
}

const columns: DataTableColumn<Row>[] = [
  { key: "id", header: "ID", render: (r) => r.id },
  { key: "name", header: "Name", render: (r) => r.name },
];

describe("DataTable state handling", () => {
  it("renders empty state when data is empty", () => {
    render(
      <DataTable
        columns={columns}
        data={[]}
        getRowKey={(r) => r.id}
        emptyTitle="Nothing here"
        emptyDescription="Connect database"
      />
    );
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
  });

  it("renders error state and triggers retry callback", () => {
    const onRetry = vi.fn();
    render(
      <DataTable
        columns={columns}
        data={[]}
        getRowKey={(r) => r.id}
        errorMessage="Query failed"
        onRetry={onRetry}
      />
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Query failed");
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders rows when data is provided", () => {
    render(
      <DataTable
        columns={columns}
        data={[{ id: "ACC-1", name: "Test Account" }]}
        getRowKey={(r) => r.id}
      />
    );
    expect(screen.getByText("ACC-1")).toBeInTheDocument();
    expect(screen.getByText("Test Account")).toBeInTheDocument();
  });
});
