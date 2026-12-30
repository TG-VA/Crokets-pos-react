import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import ProductsDelete from "./ProductsDelete";

const { deleteState } = vi.hoisted(() => ({
  deleteState: {
    products: [],
    barcode: "",
    setBarcode: vi.fn(),
    selectedProduct: null,
    setSelectedProduct: vi.fn(),
    searchModalOpen: false,
    setSearchModalOpen: vi.fn(),
    confirmText: "",
    setConfirmText: vi.fn(),
    deleting: false,
    appModal: { isOpen: false },
    closeAppModal: vi.fn(),
    inputRef: { current: null },
    handleLookup: vi.fn(),
    handleCancel: vi.fn(),
    handleDelete: vi.fn(),
    canDelete: false,
    CONFIRM_TEXT: "ELIMINAR",
    reauthorizationOpen: true,
    closeReauthorization: vi.fn(),
    handleReauthorized: vi.fn(),
    branchId: "branch-1",
  },
}));

vi.mock("./hooks/useProductsDelete", () => ({
  useProductsDelete: () => deleteState,
}));

vi.mock("../../Modals/ProductsSearchModal/ProductsSearchModal", () => ({
  default: () => null,
}));

vi.mock("../../../AppModal/AppModal", () => ({ default: () => null }));

vi.mock("../../../AdminAuthorizationModal/AdminAuthorizationModal", () => ({
  default: ({ isOpen, action, branchId, onAuthorized, onClose }) =>
    isOpen ? (
      <div data-testid="admin-auth-modal">
        {`${action}|${branchId}`}
        <button type="button" onClick={onAuthorized}>
          autorizar
        </button>
        <button type="button" onClick={onClose}>
          cerrar
        </button>
      </div>
    ) : null,
}));

describe("ProductsDelete: reautorizacion", () => {
  it("pide products_delete_access y reintenta al autorizar", () => {
    render(<ProductsDelete />);

    expect(screen.getByTestId("admin-auth-modal").textContent).toContain(
      "products_delete_access|branch-1"
    );

    fireEvent.click(screen.getByText("autorizar"));
    expect(deleteState.handleReauthorized).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("cerrar"));
    expect(deleteState.closeReauthorization).toHaveBeenCalledTimes(1);
  });
});
